// Windows service that keeps Primos running, plus the elevated steps the installer needs.
// Built by scripts/package.ts with the C# 5 compiler included in Windows, so it adds no dependency.
// Usage: PrimosService.exe run|console|install|stop|uninstall [service name] [data folder]
using System;
using System.Diagnostics;
using System.IO;
using System.Net;
using System.Reflection;
using System.ServiceProcess;
using System.Text;
using System.Text.RegularExpressions;
using System.Threading;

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
            if (!Regex.IsMatch(name, @"^\w+$")) throw new Exception("Nome de serviço inválido.");
            switch (verb)
            {
                case "run": Run(new PrimosService(name, home)); return 0;
                case "console": return new PrimosService(name, home).RunInConsole();
                case "install": Install(name, home); return 0;
                case "stop": StopService(name); return 0;
                case "uninstall": Uninstall(name); return 0;
                default: throw new Exception("Use run, console, install, stop ou uninstall.");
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

    static void Install(string name, string home)
    {
        StopService(name);
        string version = Path.GetFileName(Folder);
        if (Health(home) != null) throw new Exception("O Primos já está aberto fora do serviço. Feche-o e instale de novo.");

        string command = "\\\"" + Path.Combine(Folder, "PrimosService.exe") + "\\\" run " + name + " \\\"" + home + "\\\"";
        string account = @"NT SERVICE\" + name;
        // The service has its own Windows account: it cannot change programs or read other users' files.
        Tool("sc.exe", (Find(name) == null ? "create " : "config ") + name + " binPath= \"" + command + "\" start= auto obj= \"" + account + "\" DisplayName= \"" + name + "\"");
        Tool("sc.exe", "description " + name + " \"Servidor local do restaurante e sua base de dados.\"");
        Tool("sc.exe", "failure " + name + " reset= 86400 actions= restart/5000/restart/30000/restart/60000");

        Directory.CreateDirectory(home);
        // Keep passwords and customer data from other Windows users. S-1-5-18 is the system and S-1-5-32-544 the administrators.
        // A folder first made by Primos.cmd belongs to whoever ran it, so take it over and drop that access.
        Tool("icacls.exe", "\"" + home + "\" /setowner *S-1-5-32-544 /T /C /Q");
        Tool("icacls.exe", "\"" + home + "\" /reset");
        Tool("icacls.exe", "\"" + home + "\" /inheritance:r /grant *S-1-5-18:(OI)(CI)F *S-1-5-32-544:(OI)(CI)F \"" + account + ":(OI)(CI)F\"");

        using (var service = new ServiceController(name)) service.Start();
        var deadline = DateTime.UtcNow.AddMinutes(5);
        while (Health(home) != version)
        {
            // Stopped here means the start failed. Windows keeps retrying, but the reason is already in the log.
            if (Find(name).Status == ServiceControllerStatus.Stopped || DateTime.UtcNow > deadline) throw new Exception("O Primos foi instalado, mas não respondeu. Veja " + Path.Combine(home, @"logs\primos.log"));
            Thread.Sleep(500);
        }
        // versions\<version> → the folder that stays the same across updates.
        string root = Path.GetDirectoryName(Path.GetDirectoryName(Folder));
        File.WriteAllText(Path.Combine(root, "Primos.url"), "[InternetShortcut]\r\nURL=" + Address(home) + "/\r\n");
    }

    static void Uninstall(string name)
    {
        StopService(name);
        if (Find(name) != null) Tool("sc.exe", "delete " + name);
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
        var start = new ProcessStartInfo(Path.Combine(Environment.SystemDirectory, program), arguments)
            { UseShellExecute = false, CreateNoWindow = true, RedirectStandardOutput = true };
        using (var process = Process.Start(start))
        {
            string output = process.StandardOutput.ReadToEnd();
            process.WaitForExit();
            if (process.ExitCode != 0) throw new Exception(program + " falhou (" + process.ExitCode + "): " + output.Trim());
        }
    }
}
