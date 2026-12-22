// Windows service that keeps Primos running, plus the elevated steps the installer needs.
// Built by scripts/package.ts with the C# 5 compiler included in Windows, so it adds no dependency.
// Usage: PrimosService.exe run|console|install|start|stop|restart|uninstall|update [service name] [data folder]
//        PrimosService.exe close-tray <version folder>
//        PrimosService.exe verify <folder with latest.json, latest.sig and the setup file>
using System;
using System.Diagnostics;
using System.IO;
using System.Net;
using System.Reflection;
using System.Security.Cryptography;
using System.Security.Principal;
using System.ServiceProcess;
using System.Text;
using System.Text.RegularExpressions;
using System.Threading;
using Microsoft.Win32;

[assembly: AssemblyTitle("Primos")]
[assembly: AssemblyProduct("Primos")]

class PrimosService : ServiceBase
{
    const int LogLimit = 5 * 1024 * 1024, LogCopies = 5;
    static readonly string Folder = AppDomain.CurrentDomain.BaseDirectory.TrimEnd('\\');
    readonly string home;
    readonly object logLock = new object();
    Process launcher;
    volatile bool stopping;

    PrimosService(string name, string home)
    {
        ServiceName = name;
        this.home = home;
        CanShutdown = true;
    }

    static int Main(string[] args)
    {
        string verb = args.Length > 0 ? args[0] : "";
        string name = args.Length > 1 ? args[1] : "Primos";
        string home = args.Length > 2 ? args[2]
            : Path.Combine(Environment.GetFolderPath(Environment.SpecialFolder.CommonApplicationData), name);
        try
        {
            if (verb == "verify") { Console.WriteLine(Release.Verify(args[1]).Version); return 0; }
            if (verb == "close-tray") { CloseTrays(args[1]); return 0; }
            if (!Regex.IsMatch(name, @"^\w+$")) throw new Exception("Nome de serviço inválido.");
            switch (verb)
            {
                case "run": Run(new PrimosService(name, home)); return 0;
                case "console": return new PrimosService(name, home).RunInConsole();
                case "install": Install(name, home); return 0;
                case "start": NotUpdating(name); StartService(name); return 0;
                case "stop": NotUpdating(name); StopService(name); return 0;
                case "restart": NotUpdating(name); StopService(name); StartService(name); return 0;
                case "setup-stop": StopService(name); return 0;
                case "uninstall": Uninstall(name); return 0;
                case "update": Run(new UpdaterService(name, home)); return 0;
                default: throw new Exception("Use run, console, install, start, stop, restart, uninstall ou update.");
            }
        }
        catch (Exception error)
        {
            Console.Error.WriteLine(error.Message);
            return 1;
        }
    }

    // ---- Service ----

    protected override void OnStart(string[] args) { Launch(() => Environment.Exit(1)); }
    protected override void OnStop() { Finish(); }
    protected override void OnShutdown() { Finish(); }

    /// <summary>The same host without the service manager. Closing its input stops it.</summary>
    int RunInConsole()
    {
        var ended = new ManualResetEvent(false);
        Launch(() => ended.Set());
        var input = new Thread(() => { Console.In.ReadToEnd(); ended.Set(); }) { IsBackground = true };
        input.Start();
        ended.WaitOne();
        bool failed = launcher.HasExited;
        Finish();
        return failed ? 1 : 0;
    }

    void Launch(Action failed)
    {
        var start = new ProcessStartInfo(Path.Combine(Folder, @"node\node.exe"), "\"" + Path.Combine(Folder, @"app\server\launcher.ts") + "\" service")
        {
            WorkingDirectory = Folder, UseShellExecute = false, CreateNoWindow = true, RedirectStandardInput = true,
            RedirectStandardOutput = true, RedirectStandardError = true, StandardOutputEncoding = Encoding.UTF8, StandardErrorEncoding = Encoding.UTF8,
        };
        start.EnvironmentVariables["PRIMOS_HOME"] = home;
        // Updates need the helper service, so the server only offers them when it runs as a service itself.
        if (ServiceHandle != IntPtr.Zero) start.EnvironmentVariables["PRIMOS_SERVICE"] = ServiceName;
        launcher = new Process { StartInfo = start, EnableRaisingEvents = true };
        launcher.OutputDataReceived += (sender, e) => Log(e.Data);
        launcher.ErrorDataReceived += (sender, e) => Log(e.Data);
        launcher.Exited += (sender, e) =>
        {
            if (stopping) return;
            launcher.WaitForExit(); // Drains the last lines, which say why it ended.
            Log("O Primos parou sozinho.");
            // Leaving without reporting a stop makes Windows apply the restart rules set by Install.
            failed();
        };
        launcher.Start();
        launcher.BeginOutputReadLine();
        launcher.BeginErrorReadLine();
    }

    void Finish()
    {
        stopping = true;
        if (launcher == null) return;
        // The launcher stops the server and PostgreSQL when its input closes. That also happens if this host dies.
        try { launcher.StandardInput.Close(); } catch (IOException) { }
        // Usually seconds. A backup or migration in progress is allowed to finish rather than being cut in half.
        for (int i = 0; i < 300 && !launcher.WaitForExit(1000); i++)
            if (ServiceHandle != IntPtr.Zero) RequestAdditionalTime(5000);
        if (!launcher.HasExited) launcher.Kill();
    }

    void Log(string line)
    {
        if (line == null) return;
        lock (logLock)
        {
            try
            {
                string folder = Path.Combine(home, "logs"), file = Path.Combine(folder, "primos.log");
                Directory.CreateDirectory(folder);
                if (File.Exists(file) && new FileInfo(file).Length > LogLimit)
                {
                    File.Delete(file + "." + LogCopies);
                    for (int i = LogCopies - 1; i > 0; i--)
                        if (File.Exists(file + "." + i)) File.Move(file + "." + i, file + "." + (i + 1));
                    File.Move(file, file + ".1");
                }
                File.AppendAllText(file, DateTime.Now.ToString("yyyy-MM-dd HH:mm:ss ") + line + Environment.NewLine);
            }
            catch (IOException) { } // A full disk or an open log must not stop the restaurant.
            catch (UnauthorizedAccessException) { }
        }
    }

    // ---- Installer steps, run as administrator ----

    static string Root { get { return Path.GetDirectoryName(Path.GetDirectoryName(Folder)); } } // versions\<version> → Primos
    static string Updater(string name) { return name + "Updater"; }

    static void Install(string name, string home)
    {
        string previous = InstalledFolder(name);
        if (previous != null && (previous.Equals(Folder, StringComparison.OrdinalIgnoreCase) || !File.Exists(Path.Combine(previous, "PrimosService.exe")))) previous = null;
        StopService(name);
        if (Health(home) != null) throw new Exception("O Primos já está aberto fora do serviço. Feche-o e instale de novo.");

        string cluster = Path.Combine(home, "pg17"), saved = Path.Combine(Root, "before-update");
        bool snapshot = previous != null && Directory.Exists(cluster);
        if (snapshot)
        {
            // PostgreSQL is stopped, so a plain copy is exact. It stays where only administrators can read it.
            try
            {
                DeleteFolder(saved);
                Directory.CreateDirectory(saved);
                Tool("icacls.exe", "\"" + saved + "\" /inheritance:r /grant *S-1-5-18:(OI)(CI)F *S-1-5-32-544:(OI)(CI)F");
                CopyFolder(cluster, saved);
            }
            catch (Exception error)
            {
                DeleteFolder(saved);
                Register(name, home, previous);
                StartService(name);
                throw new Exception("Não foi possível guardar os dados antes de atualizar. A versão anterior continua. " + error.Message);
            }
        }
        try
        {
            Register(name, home, Folder);
            Protect(name, home);
            StartAndWait(name, home, Path.GetFileName(Folder));
        }
        catch (Exception error)
        {
            if (previous == null) throw;
            StopService(name);
            if (snapshot) RestoreFolder(saved, cluster);
            Register(name, home, previous);
            string back = Path.GetFileName(previous);
            // Setup already recorded the new version. The earlier one must stay installable over it.
            using (var key = Registry.LocalMachine.OpenSubKey(@"Software\Microsoft\Windows\CurrentVersion\Uninstall\" + name + "-restaurante_is1", true))
                if (key != null) key.SetValue("DisplayVersion", back);
            StartAndWait(name, home, back);
            if (snapshot) DeleteFolder(saved);
            throw new Exception("A versão " + Path.GetFileName(Folder) + " não iniciou. A versão " + back + " voltou com os dados de antes. " + error.Message);
        }
        if (snapshot) DeleteFolder(saved);
        File.WriteAllText(Path.Combine(Root, "Primos.url"), "[InternetShortcut]\r\nURL=" + Address(home) + "/api/open\r\n");
        // Keep the version just replaced and drop older ones.
        if (previous != null)
            foreach (string folder in Directory.GetDirectories(Path.GetDirectoryName(Folder)))
                if (!folder.Equals(Folder, StringComparison.OrdinalIgnoreCase) && !folder.Equals(previous, StringComparison.OrdinalIgnoreCase))
                    try { DeleteFolder(folder); } catch (IOException) { } catch (UnauthorizedAccessException) { }
    }

    /// <summary>Points both services at one version folder.</summary>
    static void Register(string name, string home, string folder)
    {
        string account = @"NT SERVICE\" + name;
        // The service has its own Windows account: it cannot change programs or read other users' files.
        Tool("sc.exe", Create(name) + " binPath= \"" + Command(folder, "run", name, home) + "\" start= auto obj= \"" + account + "\" DisplayName= \"" + name + "\"");
        Tool("sc.exe", "description " + name + " \"Servidor local do restaurante e sua base de dados.\"");
        Tool("sc.exe", "failure " + name + " reset= 86400 actions= restart/5000/restart/30000/restart/60000");
        // Installing needs the system account. This helper runs only when asked, and only installs signed versions.
        string helper = Updater(name);
        Tool("sc.exe", Create(helper) + " binPath= \"" + Command(folder, "update", name, home) + "\" start= demand obj= LocalSystem DisplayName= \"" + name + " - atualização\"");
        Tool("sc.exe", "description " + helper + " \"Instala uma versão assinada do Primos quando pedido em Gestão.\"");
        string sid = new NTAccount(account).Translate(typeof(SecurityIdentifier)).Value;
        // Windows defaults, plus permission for the Primos account to start it. It cannot change or stop it.
        Tool("sc.exe", "sdset " + helper + " D:(A;;CCLCSWRPWPDTLOCRRC;;;SY)(A;;CCDCLCSWRPWPDTLOCRSDRCWDWO;;;BA)(A;;CCLCSWLOCRRC;;;IU)(A;;CCLCSWLOCRRC;;;SU)(A;;LCRP;;;" + sid + ")");
        OpenFirewall(name, folder);
    }

    /// <summary>Lets the restaurant network, and only it, reach the HTTPS address. Nothing listens until a domain is saved in Gestão.</summary>
    static void OpenFirewall(string name, string folder)
    {
        CloseFirewall(name);
        Tool("netsh.exe", "advfirewall firewall add rule name=\"" + name + "\" dir=in action=allow protocol=TCP localport=443,80 remoteip=localsubnet profile=any program=\""
            + Path.Combine(folder, @"node\node.exe") + "\"");
    }

    // Fails when there is no rule, which is fine.
    static void CloseFirewall(string name) { Start("netsh.exe", "advfirewall firewall delete rule name=\"" + name + "\""); }

    static string Create(string service) { return (Find(service) == null ? "create " : "config ") + service; }
    static string Command(string folder, string verb, string name, string home)
    {
        return "\\\"" + Path.Combine(folder, "PrimosService.exe") + "\\\" " + verb + " " + name + " \\\"" + home + "\\\"";
    }

    /// <summary>Keeps passwords and customer data from other Windows users.</summary>
    static void Protect(string name, string home)
    {
        Directory.CreateDirectory(home);
        // A folder first made by Primos.cmd belongs to whoever ran it, so take it over and drop that access.
        // S-1-5-18 is the system and S-1-5-32-544 the administrators. /L never follows a link out of the folder.
        Tool("icacls.exe", "\"" + home + "\" /setowner *S-1-5-32-544 /T /C /L /Q");
        Tool("icacls.exe", "\"" + home + "\" /reset /L");
        Tool("icacls.exe", "\"" + home + "\" /inheritance:r /grant *S-1-5-18:(OI)(CI)F *S-1-5-32-544:(OI)(CI)F \"NT SERVICE\\" + name + ":(OI)(CI)F\"");
    }

    static void StartAndWait(string name, string home, string version)
    {
        StartService(name);
        var deadline = DateTime.UtcNow.AddMinutes(5);
        while (Health(home) != version)
        {
            // Stopped here means the start failed. Windows keeps retrying, but the reason is already in the log.
            if (Find(name).Status == ServiceControllerStatus.Stopped || DateTime.UtcNow > deadline)
                throw new Exception("Veja " + Path.Combine(home, @"logs\primos.log"));
            Thread.Sleep(500);
        }
    }

    static void StartService(string name)
    {
        using (var service = new ServiceController(name))
            if (service.Status == ServiceControllerStatus.Stopped) service.Start();
    }

    static string InstalledFolder(string name)
    {
        using (var key = Registry.LocalMachine.OpenSubKey(@"SYSTEM\CurrentControlSet\Services\" + name))
        {
            var match = Regex.Match(key == null ? "" : key.GetValue("ImagePath", "").ToString(), "^\"([^\"]+)\"");
            return match.Success ? Path.GetDirectoryName(match.Groups[1].Value) : null;
        }
    }

    static void DeleteFolder(string folder) { if (Directory.Exists(folder)) Directory.Delete(folder, true); }

    static void CopyFolder(string source, string target)
    {
        // /XJ leaves out links. Robocopy reports success with any code below 8.
        int code = Start("robocopy.exe", "\"" + source + "\" \"" + target + "\" /E /XJ /COPY:DAT /DCOPY:DAT /R:2 /W:1 /NFL /NDL /NJH /NJS /NP").Item1;
        if (code >= 8) throw new Exception("Cópia dos dados falhou (" + code + ").");
    }

    static void RestoreFolder(string saved, string cluster)
    {
        string fresh = cluster + "." + Guid.NewGuid().ToString("N"), failed = fresh + ".failed";
        CopyFolder(saved, fresh);
        Directory.Move(cluster, failed);
        Directory.Move(fresh, cluster);
        try { DeleteFolder(failed); } catch (IOException) { } catch (UnauthorizedAccessException) { }
    }

    static void Uninstall(string name)
    {
        foreach (string service in new[] { Updater(name), name })
        {
            StopService(service);
            if (Find(service) != null) Tool("sc.exe", "delete " + service);
        }
        CloseFirewall(name);
        CloseTrays(Path.Combine(Root, "versions"));
    }

    /// <summary>A stop or start in the middle of an update would look like a failed version.</summary>
    static void NotUpdating(string name)
    {
        var helper = Find(Updater(name));
        if (helper != null && helper.Status != ServiceControllerStatus.Stopped) throw new Exception("Uma atualização está em andamento.");
    }

    /// <summary>Ends the clock icons running from a folder, for every signed-in user, so its files can be replaced or removed.</summary>
    static void CloseTrays(string folder)
    {
        string inside = Path.GetFullPath(folder).TrimEnd('\\') + "\\";
        foreach (var process in Process.GetProcessesByName("PrimosTray"))
            using (process)
                try
                {
                    if (!process.MainModule.FileName.StartsWith(inside, StringComparison.OrdinalIgnoreCase)) continue;
                    process.Kill();
                    process.WaitForExit(5000);
                }
                catch (System.ComponentModel.Win32Exception) { }
                catch (InvalidOperationException) { } // Already closed.
    }

    // ---- Updates, run by the helper service as the system account ----

    /// <summary>What a release says about itself, after its signature was checked.</summary>
    class Release
    {
        public string Version, File;

        static string Field(string json, string name)
        {
            var match = Regex.Match(json, "\"" + name + "\":\\s*\"([^\"\\\\]+)\"");
            if (!match.Success) throw new Exception("Versão publicada incompleta.");
            return match.Groups[1].Value;
        }

        public static Release Verify(string folder)
        {
            string keyFile = Path.Combine(Folder, "release-key.xml");
            if (!System.IO.File.Exists(keyFile)) throw new Exception("Este Primos não tem a chave de atualizações.");
            byte[] manifest = System.IO.File.ReadAllBytes(Path.Combine(folder, "latest.json"));
            byte[] signature = Convert.FromBase64String(System.IO.File.ReadAllText(Path.Combine(folder, "latest.sig")).Trim());
            using (var key = new RSACryptoServiceProvider())
            {
                key.PersistKeyInCsp = false;
                key.FromXmlString(System.IO.File.ReadAllText(keyFile));
                if (!key.VerifyData(manifest, "SHA256", signature)) throw new Exception("Assinatura inválida.");
            }
            string json = Encoding.UTF8.GetString(manifest);
            var release = new Release { Version = Field(json, "version"), File = Field(json, "file") };
            if (!Regex.IsMatch(release.Version, @"^\d+\.\d+\.\d+$") || !Regex.IsMatch(release.File, @"^\w+-Setup-[\d.]+\.exe$")) throw new Exception("Versão publicada inválida.");
            using (var stream = System.IO.File.OpenRead(Path.Combine(folder, release.File)))
            using (var hash = SHA256.Create())
                if (BitConverter.ToString(hash.ComputeHash(stream)).Replace("-", "").ToLowerInvariant() != Field(json, "sha256")) throw new Exception("O arquivo baixado não confere.");
            return release;
        }
    }

    class UpdaterService : ServiceBase
    {
        readonly string name, home;
        public UpdaterService(string name, string home) { this.name = name; this.home = home; ServiceName = Updater(name); }

        protected override void OnStart(string[] args)
        {
            new Thread(() => { Update(); Stop(); }).Start();
        }

        void Update()
        {
            string current = Path.GetFileName(Folder), offered = "", problem = "";
            string work = Path.Combine(Root, "update"), source = Path.Combine(home, "updates");
            try
            {
                // Check a private copy: the Primos account can write to the original until the last moment.
                DeleteFolder(work);
                Directory.CreateDirectory(work);
                foreach (string file in new[] { "latest.json", "latest.sig" }) File.Copy(Path.Combine(source, file), Path.Combine(work, file));
                foreach (string file in Directory.GetFiles(source, name + "-Setup-*.exe")) File.Copy(file, Path.Combine(work, Path.GetFileName(file)));
                var release = Release.Verify(work);
                offered = release.Version;
                if (new Version(offered) <= new Version(current)) throw new Exception("A versão " + offered + " não é mais nova.");
                int code = Start(Path.Combine(work, release.File), "/VERYSILENT /SUPPRESSMSGBOXES /NORESTART").Item1;
                if (code != 0)
                {
                    // 10 is the setup's own code for "copied, but did not start". Any other code means nothing was switched.
                    problem = code == 10 && Health(home) == current ? "A versão nova não iniciou. A anterior voltou com os dados de antes."
                        : "A instalação falhou (" + code + ").";
                }
            }
            catch (Exception error) { problem = error.Message; }
            try { if (Find(name).Status == ServiceControllerStatus.Stopped) StartService(name); } catch (Exception) { }
            try { DeleteFolder(work); } catch (IOException) { } catch (UnauthorizedAccessException) { }
            // Beside the programs, where the Primos account can read it but not plant a link for the system account to follow.
            File.WriteAllText(Path.Combine(Root, "update-result.json"), "{\"from\":" + Json(current) + ",\"to\":" + Json(offered)
                + ",\"at\":" + Json(DateTime.UtcNow.ToString("yyyy-MM-ddTHH:mm:ssZ")) + ",\"problem\":" + Json(problem) + "}");
        }

        static string Json(string text)
        {
            return "\"" + Regex.Replace(text, "[\"\\\\\\x00-\\x1f]", match => "\\u" + ((int)match.Value[0]).ToString("x4")) + "\"";
        }
    }

    static ServiceController Find(string name)
    {
        foreach (var service in ServiceController.GetServices())
            if (service.ServiceName.Equals(name, StringComparison.OrdinalIgnoreCase)) return service;
        return null;
    }

    static void StopService(string name)
    {
        var service = Find(name);
        if (service == null) return;
        var deadline = DateTime.UtcNow.AddSeconds(330);
        while (service.Status != ServiceControllerStatus.Stopped)
        {
            if (DateTime.UtcNow > deadline) throw new Exception("O serviço não parou.");
            if (service.Status == ServiceControllerStatus.Running) service.Stop();
            Thread.Sleep(300);
            service.Refresh();
        }
    }

    static string Address(string home)
    {
        string file = Path.Combine(home, "config.json");
        if (!File.Exists(file)) return null;
        var port = Regex.Match(File.ReadAllText(file), "\"apiPort\":\\s*(\\d+)");
        return port.Success ? "http://127.0.0.1:" + port.Groups[1].Value : null;
    }

    /// <summary>The version that answers for this data folder, or null.</summary>
    static string Health(string home)
    {
        try
        {
            string address = Address(home);
            if (address == null) return null;
            var request = (HttpWebRequest)WebRequest.Create(address + "/api/health");
            request.Timeout = 3000;
            request.Proxy = null;
            using (var response = request.GetResponse())
            using (var reader = new StreamReader(response.GetResponseStream()))
            {
                var match = Regex.Match(reader.ReadToEnd(), "\"database\":\"connected\".*\"version\":\"([^\"]+)\"");
                return match.Success ? match.Groups[1].Value : null;
            }
        }
        catch (WebException) { return null; }
        catch (IOException) { return null; }
    }

    static void Tool(string program, string arguments)
    {
        var result = Start(program, arguments);
        if (result.Item1 != 0) throw new Exception(program + " falhou (" + result.Item1 + "): " + result.Item2.Trim());
    }

    /// <summary>Exit code and output. A bare name means the Windows program, whatever PATH says.</summary>
    static Tuple<int, string> Start(string program, string arguments)
    {
        var start = new ProcessStartInfo(Path.Combine(Environment.SystemDirectory, program), arguments)
            { UseShellExecute = false, CreateNoWindow = true, RedirectStandardOutput = true };
        using (var process = Process.Start(start))
        {
            string output = process.StandardOutput.ReadToEnd();
            process.WaitForExit();
            return Tuple.Create(process.ExitCode, output);
        }
    }
}
