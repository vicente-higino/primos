// Windows service that keeps Primos running, plus the elevated steps the installer needs.
// Built by scripts/package.ts with the C# 5 compiler included in Windows, so it adds no dependency.
// Usage: PrimosService.exe run|console|install|start|stop|restart|uninstall|update [service name] [data folder]
//        PrimosService.exe close-tray <version folder>
//        PrimosService.exe setup-stop|setup-start <service name>   (around the copying of files)
//        PrimosService.exe verify <folder with latest.json, latest.sig and the setup file>
using System;
using System.Collections.Generic;
using System.Diagnostics;
using System.IO;
using System.Net;
using System.Reflection;
using System.Runtime.InteropServices;
using System.Security.Cryptography;
using System.Security.Principal;
using System.ServiceProcess;
using System.Text;
using System.Text.RegularExpressions;
using System.Threading;
using System.Threading.Tasks;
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
            if (verb == "verify") { Console.WriteLine(Release.Verify(args[1], false).Version); return 0; }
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
                case "setup-start": if (Find(name) != null) StartService(name); return 0;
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

    protected override void OnStart(string[] args)
    {
        Launch(() => Environment.Exit(1));
        if (Journal.Interrupted(Root)) AskHelper();
    }

    /// <summary>This account can neither change versions nor the shortcut. The helper decides by itself what is left to do.</summary>
    void AskHelper()
    {
        // In the background: Windows is still waiting for this service to report that it started. Asked again while the update
        // is still unfinished and nobody works on it: while Windows starts, one request can be refused.
        new Thread(() =>
        {
            for (int i = 1; i <= 6; i++)
            {
                try { Start("sc.exe", "start " + Updater(ServiceName) + " recover"); } catch (Exception) { }
                Thread.Sleep(30000 * i);
                if (!Journal.Interrupted(Root)) return;
            }
        }) { IsBackground = true }.Start();
    }

    /// <summary>The launcher moved to another web port because another program took the usual one.</summary>
    void CheckShortcut(string line)
    {
        if (ServiceHandle == IntPtr.Zero || !line.StartsWith("Pronto: ")) return;
        string file = Path.Combine(Root, "Primos.url");
        try { if (File.Exists(file) && File.ReadAllText(file) != Shortcut(home)) AskHelper(); }
        catch (IOException) { }
        catch (UnauthorizedAccessException) { }
    }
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
        // Where the steps and the result of an update lie, for the server to read.
        start.EnvironmentVariables["PRIMOS_PROGRAMS"] = Root;
        // Updates need the helper service, so the server only offers them when it runs as a service itself.
        if (ServiceHandle != IntPtr.Zero) start.EnvironmentVariables["PRIMOS_SERVICE"] = ServiceName;
        launcher = new Process { StartInfo = start, EnableRaisingEvents = true };
        launcher.OutputDataReceived += (sender, e) => { Log(e.Data); if (e.Data != null) CheckShortcut(e.Data); };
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

    internal static string Root { get { return Path.GetDirectoryName(Path.GetDirectoryName(Folder)); } } // versions\<version> → Primos
    static string Updater(string name) { return name + "Updater"; }

    /// <summary>What Install changes in Windows. The test of interrupted updates replaces it, since services need an administrator.</summary>
    internal class Machine
    {
        public virtual string Installed(string name) { return InstalledFolder(name); }
        public virtual long Free(string folder) { return new DriveInfo(Path.GetPathRoot(folder)).AvailableFreeSpace; }
        public virtual void Register(string name, string home, string folder) { PrimosService.Register(name, home, folder); }
        public virtual void Protect(string name, string home) { PrimosService.Protect(name, home); }
        public virtual void Close(string folder) { Tool("icacls.exe", "\"" + folder + "\" /inheritance:r /grant *S-1-5-18:(OI)(CI)F *S-1-5-32-544:(OI)(CI)F"); }
        public virtual void Start(string name) { StartService(name); }
        public virtual void Restarts(string name, bool on) { PrimosService.Restarts(name, on); }
        public virtual void Stop(string name) { StopService(name); }
        public virtual double Minutes(int usual) { return usual; }
        public virtual void Settle(string folder) { PrimosService.Settle(folder); }
        public virtual void Shortcuts(string name) { PrimosService.Shortcuts(name); }
        public virtual bool Stopped(string name) { return Find(name).Status == ServiceControllerStatus.Stopped; }
        /// <summary>
        /// The version in Windows' list of programs, which decides what can be installed over it, and the icon that starts with
        /// Windows. A setup records its own version before trying it. An update of only the changed files has no setup.
        /// </summary>
        public virtual void List(string name, string version)
        {
            string tray = Path.Combine(Root, "versions", version, "PrimosTray.exe");
            if (File.Exists(tray))
                using (var key = Registry.LocalMachine.CreateSubKey(@"Software\Microsoft\Windows\CurrentVersion\Run"))
                    key.SetValue(name, "\"" + tray + "\" " + name);
            using (var key = Registry.LocalMachine.OpenSubKey(@"Software\Microsoft\Windows\CurrentVersion\Uninstall\" + name + "-restaurante_is1", true))
                if (key != null) key.SetValue("DisplayVersion", version);
        }
    }
    internal static Machine machine = new Machine();

    /// <summary>
    /// How far an update got, so one cut off by a power failure can be finished or undone at the next start. It lies beside
    /// the programs, where the Primos account can read it but not change it. Steps are only added, never rewritten, and the
    /// file stays open during an install: who can open it knows that nobody is working. The installer of the previous version
    /// may have to read it, and knows only the three steps, so a note is followed by the current step again.
    /// </summary>
    internal class Journal : IDisposable
    {
        // Copying: nothing changed yet. Trying: the new version may be in use. Returning: the data is being put back, until
        // Windows points to the previous version again.
        public const string Copying = "copying", Trying = "trying", Returning = "returning";
        // Notes. Opened: the new version works and may take orders, which its server waits for (server/trial.ts). Used: it did.
        // Keep: the database being replaced stays in the data folder.
        public const string Opened = "opened", Used = "used", Keep = "keep";
        readonly FileStream file;
        readonly HashSet<string> lines = new HashSet<string>();
        public string Previous, Step = Copying;

        Journal(FileStream file) { this.file = file; }
        static string At(string root) { return Path.Combine(root, "update-steps.txt"); }

        public static Journal Begin(string root, string previous)
        {
            var journal = new Journal(new FileStream(At(root), FileMode.Create, FileAccess.ReadWrite, FileShare.Read)) { Previous = previous };
            journal.Add(previous);
            journal.Add(Copying);
            return journal;
        }

        /// <summary>The steps of an interrupted install, or null when there is none or one is running now.</summary>
        public static Journal Resume(string root)
        {
            if (!File.Exists(At(root))) return null;
            FileStream file;
            try { file = new FileStream(At(root), FileMode.Open, FileAccess.ReadWrite, FileShare.Read); }
            catch (IOException) { return null; }
            var bytes = new byte[file.Length];
            file.Read(bytes, 0, bytes.Length);
            // The last line counts only when complete.
            string[] lines = Encoding.UTF8.GetString(bytes).Split('\n');
            var journal = new Journal(file) { Previous = lines[0] };
            if (lines.Length > 2) journal.Step = lines[lines.Length - 2];
            for (int i = 1; i < lines.Length - 1; i++) journal.lines.Add(lines[i]);
            if (lines.Length > 2) return journal;
            journal.Finish(root); // Cut while the first lines were written, before anything else.
            return null;
        }

        public static bool Interrupted(string root)
        {
            if (!File.Exists(At(root))) return false;
            try { using (new FileStream(At(root), FileMode.Open, FileAccess.Read, FileShare.Read)) return true; }
            catch (IOException) { return false; }
            catch (UnauthorizedAccessException) { return false; }
        }

        public void Add(string step)
        {
            Write(step + "\n");
            Step = step;
        }

        public bool Has(string note) { return lines.Contains(note); }
        public void Note(string note)
        {
            if (!lines.Add(note)) return;
            Write(note + "\n" + Step + "\n");
        }

        void Write(string text)
        {
            byte[] line = Encoding.UTF8.GetBytes(text);
            file.Seek(0, SeekOrigin.End);
            file.Write(line, 0, line.Length);
            file.Flush(true);
        }

        /// <summary>Ends it. Always before the saved data is deleted: a step without that data could not be undone.</summary>
        public void Finish(string root)
        {
            file.Dispose();
            // Kept open by an antivirus, for example. A list left behind only makes the next start confirm the same version again.
            try { Again(() => File.Delete(At(root))); } catch (IOException) { } catch (UnauthorizedAccessException) { }
        }

        public void Dispose() { file.Dispose(); }
    }

    // ---- What went wrong, and what is told about it ----

    /// <summary>A failure with its cause, one of the words in src/updates.ts, which holds what the operator reads.</summary>
    internal class Problem : Exception
    {
        public readonly string Cause;
        public Problem(string cause, string message) : base(message) { Cause = cause; }
    }

    static string CauseOf(Exception error)
    {
        var known = error as Problem;
        if (known != null) return known.Cause;
        int code = error is IOException ? error.HResult & 0xffff : 0;
        return code == 112 || code == 39 ? "space" : code == 32 || code == 33 || error is UnauthorizedAccessException ? "locked" : "other";
    }

    /// <summary>How an update ended. Kind is updated, returned, failed (nothing was changed) or closed (nothing opens).</summary>
    internal class Outcome
    {
        public string From = "", To = "", Kind = "updated", Cause = "", Problem = "";
        /// <summary>The new version was in use, and what was recorded in it is only in the database that was kept.</summary>
        public bool Kept;
    }

    static string ResultFile { get { return Path.Combine(Root, "update-result.json"); } }
    static string LastReport() { try { return File.ReadAllText(ResultFile); } catch (IOException) { return ""; } catch (UnauthorizedAccessException) { return ""; } }

    /// <summary>Beside the programs, where the Primos account can read it but not plant a link for the system account to follow.</summary>
    internal static void Report(Outcome outcome)
    {
        string text = "{\"from\":" + Json(outcome.From) + ",\"to\":" + Json(outcome.To) + ",\"at\":" + Json(DateTime.UtcNow.ToString("yyyy-MM-ddTHH:mm:ssZ"))
            + ",\"outcome\":" + Json(outcome.Kind) + ",\"cause\":" + Json(outcome.Cause) + ",\"kept\":" + (outcome.Kept ? "true" : "false")
            + ",\"problem\":" + Json(outcome.Problem) + "}";
        string fresh = ResultFile + ".new";
        try
        {
            // Moved into place whole, so a power cut never leaves half an answer.
            Again(() =>
            {
                byte[] bytes = Encoding.UTF8.GetBytes(text);
                using (var file = new FileStream(fresh, FileMode.Create, FileAccess.Write)) { file.Write(bytes, 0, bytes.Length); file.Flush(true); }
                if (File.Exists(ResultFile)) File.Replace(fresh, ResultFile, null); else File.Move(fresh, ResultFile);
            });
        }
        catch (IOException) { } // Telling about an update must not make it fail.
        catch (UnauthorizedAccessException) { }
    }

    static string Json(string text)
    {
        return "\"" + Regex.Replace(text, "[\"\\\\\\x00-\\x1f]", match => "\\u" + ((int)match.Value[0]).ToString("x4")) + "\"";
    }

    /// <summary>Told first: a list of steps that is gone must never leave an update without its result.</summary>
    static Outcome End(Journal journal, Outcome outcome)
    {
        Report(outcome);
        journal.Finish(Root);
        return outcome;
    }

    /// <summary>How far the helper got, for the screen that waits. Primos is still open until "switching".</summary>
    static void Progress(string text)
    {
        string file = Path.Combine(Root, "update-progress.txt");
        try { if (text == null) File.Delete(file); else File.WriteAllText(file, text); }
        catch (IOException) { }
        catch (UnauthorizedAccessException) { }
    }

    /// <summary>One install or recovery at a time, whoever asked: the helper or a person with a setup file.</summary>
    static IDisposable Alone()
    {
        for (var limit = DateTime.UtcNow.AddMinutes(10); ; Thread.Sleep(500))
            try { return new FileStream(Path.Combine(Root, "update.lock"), FileMode.OpenOrCreate, FileAccess.ReadWrite, FileShare.None, 1, FileOptions.DeleteOnClose); }
            catch (IOException) { if (DateTime.UtcNow > limit) throw new Problem("busy", "Outra atualização está em andamento."); }
            catch (UnauthorizedAccessException) { if (DateTime.UtcNow > limit) throw; }
    }

    // ---- Files ----

    /// <summary>An antivirus, a backup program or a tool that is just ending may hold a file for some seconds.</summary>
    static void Again(Action work)
    {
        for (int i = 1; ; i++)
            try { work(); return; }
            catch (IOException error) { if (i == 8 || CauseOf(error) == "space" || error is FileNotFoundException || error is DirectoryNotFoundException) throw; Thread.Sleep(250 * i); }
            catch (UnauthorizedAccessException) { if (i == 8) throw; Thread.Sleep(250 * i); }
    }

    /// <summary>What is no longer needed. Whatever cannot be removed now must not be told as a failed update.</summary>
    static void Tidy(string folder)
    {
        try { DeleteFolder(folder); } catch (IOException) { } catch (UnauthorizedAccessException) { }
    }

    [DllImport("kernel32.dll", CharSet = CharSet.Unicode, SetLastError = true)]
    static extern Microsoft.Win32.SafeHandles.SafeFileHandle CreateFile(string name, uint access, FileShare share, IntPtr security, FileMode mode, uint flags, IntPtr template);
    [DllImport("kernel32.dll", SetLastError = true)]
    static extern bool FlushFileBuffers(Microsoft.Win32.SafeHandles.SafeFileHandle file);

    /// <summary>
    /// Windows writes copied files to the disk some seconds later. A power cut in between leaves them with the right name and
    /// size and nothing inside. An administrator may ask for the whole drive at once, otherwise file by file.
    /// </summary>
    static void Settle(string folder)
    {
        using (var drive = CreateFile(@"\\.\" + Path.GetPathRoot(Path.GetFullPath(folder)).TrimEnd('\\'), 0xC0000000, FileShare.ReadWrite, IntPtr.Zero, FileMode.Open, 0, IntPtr.Zero))
            if (!drive.IsInvalid && FlushFileBuffers(drive)) return;
        foreach (string file in Directory.GetFiles(folder, "*", SearchOption.AllDirectories))
            try { using (var open = new FileStream(file, FileMode.Open, FileAccess.Write, FileShare.ReadWrite | FileShare.Delete)) open.Flush(true); }
            catch (UnauthorizedAccessException) { } // Marked as read only.
    }

    const long Spare = 1073741824;
    static bool SameDrive(string a, string b) { return Path.GetPathRoot(a).Equals(Path.GetPathRoot(b), StringComparison.OrdinalIgnoreCase); }
    /// <summary>Each file inside and its size. The database may be open, and removes files of its own meanwhile.</summary>
    static Dictionary<string, long> Sizes(string folder)
    {
        var sizes = new Dictionary<string, long>(StringComparer.OrdinalIgnoreCase);
        foreach (string file in Directory.GetFiles(folder, "*", SearchOption.AllDirectories))
            try { sizes[file.Substring(folder.Length)] = new FileInfo(file).Length; } catch (FileNotFoundException) { }
        return sizes;
    }

    static string Cluster(string home) { return Path.Combine(home, "pg17"); }
    static string Saved { get { return Path.Combine(Root, "before-update"); } }

    /// <summary>Going back needs a second copy beside the first. Better not to start than to be unable to return.</summary>
    static void Room(string home)
    {
        if (!Directory.Exists(Cluster(home))) return;
        long size = 0;
        foreach (long each in Sizes(Cluster(home)).Values) size += each;
        if (machine.Free(home) < size + Spare || machine.Free(Root) < size + Spare || machine.Free(home) < (SameDrive(home, Root) ? 2 : 1) * size + Spare)
            throw new Problem("space", "Falta espaço livre no disco. Libere pelo menos " + Math.Ceiling((2 * size + Spare) / 1073741824.0) + " GB e tente de novo.");
    }

    // ---- Changing versions ----

    internal static void Install(string name, string home)
    {
        string version = Path.GetFileName(Folder), from = "";
        bool told = false;
        try
        {
            using (Alone())
            {
                // An earlier update that was cut off comes first, or its data would be taken for good.
                if (Journal.Interrupted(Root))
                {
                    machine.Stop(name);
                    using (var journal = Journal.Resume(Root))
                        if (journal != null)
                        {
                            var earlier = Recover(name, home, journal);
                            if (earlier.Kind == "closed") { told = true; throw new Problem(earlier.Cause, earlier.Problem); }
                        }
                }
                string previous = machine.Installed(name);
                if (previous != null && (previous.Equals(Folder, StringComparison.OrdinalIgnoreCase) || !File.Exists(Path.Combine(previous, "PrimosService.exe")))) previous = null;
                if (previous != null) from = Path.GetFileName(previous);
                // Looked at while Primos is still open, so a full disk costs the restaurant nothing.
                if (previous != null) Room(home);
                machine.Settle(Folder);
                machine.Stop(name);
                if (Ask(home) != null) throw new Problem("open", "O Primos já está aberto fora do serviço. Feche-o e instale de novo.");
                if (previous == null)
                {
                    machine.Register(name, home, Folder);
                    machine.Protect(name, home);
                    StartAndWait(name, home, version, null, 5);
                }
                else
                    using (var journal = Journal.Begin(Root, previous))
                    {
                        Save(name, home, previous, journal);
                        var outcome = Try(name, home, version, previous, journal);
                        told = true;
                        if (outcome.Kind != "updated") throw new Problem(outcome.Cause, outcome.Problem);
                    }
                Installed(name, home, previous);
            }
        }
        catch (Exception error)
        {
            // Setup already wrote its own version in the list of programs.
            if (!told && from != "")
            {
                List(name, from);
                // Windows still points to the previous version, whatever failed.
                try { machine.Start(name); } catch (Exception) { }
                Report(new Outcome { From = from, To = version, Kind = "failed", Cause = CauseOf(error), Problem = error.Message });
            }
            throw;
        }
    }

    /// <summary>Copies the database, with Primos stopped. On any failure the previous version opens again, with nothing changed.</summary>
    static void Save(string name, string home, string previous, Journal journal)
    {
        if (!Directory.Exists(Cluster(home))) return;
        try
        {
            StopDatabase(previous, home);
            DeleteFolder(Saved);
            Room(home);
            Directory.CreateDirectory(Saved);
            machine.Close(Saved);
            CopyFolder(Cluster(home), Saved);
        }
        catch (Exception error)
        {
            // The restaurant opens before anything is tidied up.
            journal.Finish(Root);
            machine.Start(name);
            Tidy(Saved);
            throw new Problem(CauseOf(error), "Não foi possível guardar os dados antes de atualizar. A versão anterior continua. " + error.Message);
        }
    }

    static Outcome Try(string name, string home, string version, string previous, Journal journal)
    {
        // Left by an earlier try of the same version.
        Again(() => File.Delete(InUseFile(home)));
        journal.Add(Journal.Trying);
        try
        {
            machine.Register(name, home, Folder);
            NoRestarts(name);
            machine.Protect(name, home);
            StartAndWait(name, home, version, journal, 5);
        }
        catch (Exception error)
        {
            return GoBack(name, home, journal, false, version, CauseOf(error), "A versão " + version + " não iniciou. " + error.Message + ". ");
        }
        return Works(name, home, version, previous, journal);
    }

    /// <summary>The new version answers. Nothing after this may be told as a failure, or bring the previous one back.</summary>
    static Outcome Works(string name, string home, string version, string previous, Journal journal)
    {
        for (int i = 0; i < 3; i++)
            try { machine.Restarts(name, true); break; } catch (Exception) { Thread.Sleep(1000); }
        List(name, version);
        var outcome = End(journal, new Outcome { From = Path.GetFileName(previous), To = version });
        Tidy(Saved);
        return outcome;
    }

    /// <summary>Only a precaution, so never a reason to give up a version.</summary>
    static void NoRestarts(string name) { try { machine.Restarts(name, false); } catch (Exception) { } }
    static void List(string name, string version) { try { machine.List(name, version); } catch (Exception) { } }

    /// <summary>After a version answered: its shortcut, and room for the next one.</summary>
    static void Installed(string name, string home, string previous)
    {
        WriteShortcut(home);
        machine.Shortcuts(name);
        // Keep the version just replaced and drop older ones.
        if (previous != null)
            foreach (string folder in Directory.GetDirectories(Path.GetDirectoryName(Folder)))
                if (!folder.Equals(Folder, StringComparison.OrdinalIgnoreCase) && !folder.Equals(previous, StringComparison.OrdinalIgnoreCase)) Tidy(folder);
    }

    static string Shortcut(string home) { return "[InternetShortcut]\r\nURL=" + Address(home) + "/api/open\r\n"; }
    static void WriteShortcut(string home)
    {
        try { File.WriteAllText(Path.Combine(Root, "Primos.url"), Shortcut(home)); } catch (IOException) { } catch (UnauthorizedAccessException) { }
    }

    /// <summary>
    /// The shortcuts open Primos.exe, which can start a stopped service. An update of only the changed files has no setup, so
    /// this also changes the ones that still open the address. Shortcuts the person deleted stay deleted.
    /// </summary>
    static void Shortcuts(string name)
    {
        string program = Path.Combine(Root, "Primos.exe");
        try { File.Copy(Path.Combine(Folder, "PrimosTray.exe"), program, true); }
        catch (IOException) { } // Open right now. The one already there works with any version.
        catch (UnauthorizedAccessException) { }
        if (!File.Exists(program)) return;
        foreach (var place in new[] { Environment.SpecialFolder.CommonDesktopDirectory, Environment.SpecialFolder.CommonPrograms })
            try
            {
                string file = Path.Combine(Environment.GetFolderPath(place), name + ".lnk");
                if (File.Exists(file)) Retarget(file, Path.Combine(Root, "Primos.url"), program);
            }
            catch (Exception) { } // A shortcut must never fail an update.
    }

    internal static void Retarget(string file, string from, string to)
    {
        var type = Type.GetTypeFromProgID("WScript.Shell", true);
        object shell = Activator.CreateInstance(type);
        object link = type.InvokeMember("CreateShortcut", BindingFlags.InvokeMethod, null, shell, new object[] { file });
        var target = (string)link.GetType().InvokeMember("TargetPath", BindingFlags.GetProperty, null, link, null);
        if (!from.Equals(target, StringComparison.OrdinalIgnoreCase)) return;
        link.GetType().InvokeMember("TargetPath", BindingFlags.SetProperty, null, link, new object[] { to });
        link.GetType().InvokeMember("Save", BindingFlags.InvokeMethod, null, link, null);
    }

    /// <summary>Written by server/trial.ts just before a version takes its first request.</summary>
    static string InUseFile(string home) { return Path.Combine(home, "version-in-use.txt"); }
    static bool InUse(string home, string version)
    {
        try { return File.ReadAllText(InUseFile(home)).Trim() == version; }
        catch (FileNotFoundException) { return false; }
        catch (IOException) { return true; } // Not known, so nothing recorded in it may be lost.
        catch (UnauthorizedAccessException) { return true; }
    }

    /// <summary>Both versions work with the same database, so going back needs no older data.</summary>
    static bool SameBase(string a, string b)
    {
        try
        {
            var names = new List<HashSet<string>>();
            foreach (string version in new[] { a, b })
            {
                var each = new HashSet<string>();
                foreach (string folder in Directory.GetDirectories(Path.Combine(version, @"app\prisma\migrations"))) each.Add(Path.GetFileName(folder));
                names.Add(each);
            }
            return names[0].Count > 0 && names[0].SetEquals(names[1]);
        }
        catch (IOException) { return false; }
    }

    /// <summary>
    /// Puts the previous version back, with its data as it was. Can be repeated from the start after being cut off, and tries
    /// more than once by itself, since until it ends the restaurant is closed.
    /// </summary>
    static Outcome GoBack(string name, string home, Journal journal, bool interrupted, string version, string cause, string reason)
    {
        for (int i = 1; ; i++)
            try { return Return(name, home, journal, interrupted, version, cause, reason); }
            catch (Exception error)
            {
                if (i < 3) { Thread.Sleep(5000 * i); continue; }
                // The list of steps stays, and the next start tries again. Nothing is deleted.
                var outcome = new Outcome { From = Path.GetFileName(journal.Previous), To = version, Kind = "closed", Cause = CauseOf(error),
                    Problem = "A atualização não terminou e a versão anterior não voltou. " + error.Message };
                Report(outcome);
                return outcome;
            }
    }

    static Outcome Return(string name, string home, Journal journal, bool interrupted, string version, string cause, string reason)
    {
        string current = machine.Installed(name) ?? journal.Previous, back = Path.GetFileName(journal.Previous);
        bool switched = current.Equals(journal.Previous, StringComparison.OrdinalIgnoreCase);
        // Or Windows would open the version that failed again while its data is being replaced.
        NoRestarts(name);
        machine.Stop(name);
        if (!switched && InUse(home, Path.GetFileName(current))) journal.Note(Journal.Used);
        // What the new version recorded stays where it is, whenever the previous one can read it.
        bool same = journal.Step == Journal.Trying && journal.Has(Journal.Used) && (switched || SameBase(current, journal.Previous));
        // Windows points to the previous version only after its data is back. From then on it may hold new orders.
        if (!same && (journal.Step != Journal.Returning || !switched))
        {
            if (interrupted || journal.Has(Journal.Used)) journal.Note(Journal.Keep);
            if (journal.Step != Journal.Returning) journal.Add(Journal.Returning);
            if (Directory.Exists(Saved))
            {
                StopDatabase(current, home);
                RestoreFolder(Saved, Cluster(home), journal.Has(Journal.Keep));
            }
        }
        machine.Register(name, home, journal.Previous);
        List(name, back);
        // Waits long: there is no other version to turn to.
        StartAndWait(name, home, back, null, 35);
        bool kept = !same && journal.Has(Journal.Used);
        var outcome = End(journal, new Outcome { From = back, To = version, Kind = "returned", Cause = cause, Kept = kept,
            Problem = reason + "A versão " + back + " voltou " + (same ? "com todos os dados." : "com os dados de antes.") });
        Tidy(Saved);
        return outcome;
    }

    /// <summary>
    /// Finishes or undoes an update that was cut off. Runs at once when Windows starts, before new orders depend on it.
    /// </summary>
    internal static Outcome Recover(string name, string home, Journal journal)
    {
        string current = machine.Installed(name), previous = journal.Previous, back = Path.GetFileName(previous);
        bool switched = !previous.Equals(current, StringComparison.OrdinalIgnoreCase);
        string version = switched && current != null ? Path.GetFileName(current) : "";
        if (journal.Step == Journal.Copying || (journal.Step == Journal.Trying && !switched))
        {
            // The new version never ran, or left its data where it was. The restaurant opens before anything is tidied up.
            var stayed = End(journal, new Outcome { From = back, Kind = "failed", Cause = "interrupted",
                Problem = "A atualização foi interrompida antes de trocar a versão. A versão " + back + " continua." });
            List(name, back);
            machine.Start(name);
            Tidy(Saved);
            return stayed;
        }
        if (journal.Step == Journal.Trying)
        {
            bool works = false;
            try
            {
                NoRestarts(name);
                // PostgreSQL may have to repair its files first, so this waits longer than a normal install.
                StartAndWait(name, home, version, journal, 35);
                works = true;
            }
            catch (Exception) { }
            if (works)
            {
                var finished = Works(name, home, version, previous, journal);
                WriteShortcut(home);
                machine.Shortcuts(name);
                return finished;
            }
        }
        // The database that did not open stays in the data folder, in case the new version did run for a while.
        return GoBack(name, home, journal, journal.Step == Journal.Trying, version, "interrupted", "A atualização foi interrompida e a versão nova não iniciou. ");
    }

    /// <summary>A database left open by a launcher that crashed would make the copy of its files useless.</summary>
    static void StopDatabase(string version, string home)
    {
        string cluster = Cluster(home), program = Path.Combine(version, @"pgsql\bin\pg_ctl.exe");
        if (!File.Exists(Path.Combine(cluster, "postmaster.pid"))) return;
        Start(program, "-D \"" + cluster + "\" -m fast -w -t 120 stop");
        if (Start(program, "-D \"" + cluster + "\" status").Item1 == 0) throw new Exception("A base de dados não fechou.");
    }

    /// <summary>Points both services at one version folder.</summary>
    static void Register(string name, string home, string folder)
    {
        string account = @"NT SERVICE\" + name;
        // The service has its own Windows account: it cannot change programs or read other users' files.
        Tool("sc.exe", Create(name) + " binPath= \"" + Command(folder, "run", name, home) + "\" start= auto obj= \"" + account + "\" DisplayName= \"" + name + "\"");
        Tool("sc.exe", "description " + name + " \"Servidor local do restaurante e sua base de dados.\"");
        Restarts(name, true);
        // Also when the service could not even start its programs, such as while an antivirus holds them.
        Tool("sc.exe", "failureflag " + name + " 1");
        // Installing needs the system account. This helper runs only when asked, and only installs signed versions.
        string helper = Updater(name);
        Tool("sc.exe", Create(helper) + " binPath= \"" + Command(folder, "update", name, home) + "\" start= demand obj= LocalSystem DisplayName= \"" + name + " - atualização\"");
        Tool("sc.exe", "description " + helper + " \"Instala uma versão assinada do Primos quando pedido em Gestão.\"");
        string sid = new NTAccount(account).Translate(typeof(SecurityIdentifier)).Value;
        // Windows defaults, plus permission for the Primos account to start it. It cannot change or stop it.
        Tool("sc.exe", "sdset " + helper + " D:(A;;CCLCSWRPWPDTLOCRRC;;;SY)(A;;CCDCLCSWRPWPDTLOCRSDRCWDWO;;;BA)(A;;CCLCSWLOCRRC;;;IU)(A;;CCLCSWLOCRRC;;;SU)(A;;LCRP;;;" + sid + ")");
        OpenFirewall(name, folder);
    }

    /// <summary>
    /// Whether Windows opens Primos again after a failure. Off while a new version is tried: Windows waits before it does so,
    /// and could open that version in the middle of the return to the previous one.
    /// </summary>
    static void Restarts(string name, bool on)
    {
        Tool("sc.exe", "failure " + name + (on ? " reset= 86400 actions= restart/5000/restart/30000/restart/60000" : " reset= 0 actions= \"\""));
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

    /// <summary>What the launcher is doing: database, copy, migration or server. Empty for versions that do not say it.</summary>
    static string Stage(string home, string version)
    {
        try
        {
            string[] parts = File.ReadAllText(Path.Combine(home, "start-stage.txt")).Trim().Split(' ');
            return parts.Length == 2 && parts[0] == version ? parts[1] : "";
        }
        catch (IOException) { return ""; }
        catch (UnauthorizedAccessException) { return ""; }
    }

    /// <summary>
    /// Until the version answers for some seconds in a row. With a list of steps, the version first proves itself without
    /// taking orders, and is let open here. Opening a database, copying it and changing it may take long without anything
    /// being wrong. A start that fails is tried twice more, since a busy port or an antivirus passes.
    /// </summary>
    static void StartAndWait(string name, string home, string version, Journal journal, int minutes)
    {
        try { File.Delete(Path.Combine(home, "start-stage.txt")); } catch (IOException) { } catch (UnauthorizedAccessException) { }
        string log = "Veja " + Path.Combine(home, @"logs\primos.log"), stage = "";
        int failures = 0, answers = 0;
        var longest = DateTime.UtcNow.AddMinutes(35);
        double patience = machine.Minutes(minutes);
        var limit = DateTime.UtcNow.AddMinutes(patience);
        for (bool first = true; ; first = false)
        {
            if (first || machine.Stopped(name))
            {
                // A change of the database that fails would only fail again.
                if (!first && (++failures == 3 || stage == "migration")) throw new Problem(stage == "database" || stage == "migration" || stage == "copy" ? stage : "start", log);
                if (!first) Thread.Sleep(2000);
                try { machine.Start(name); } catch (Exception) { if (failures == 2) throw new Problem("start", log); }
                answers = 0;
            }
            var answer = Ask(home);
            if (answer != null && answer.Version == version)
            {
                if (answer.Trial) { if (journal != null) journal.Note(Journal.Opened); }
                else if (++answers == 4) return;
            }
            else answers = 0;
            string now = Stage(home, version);
            if (now != stage) { stage = now; limit = DateTime.UtcNow.AddMinutes(patience); }
            if (DateTime.UtcNow > (stage == "" || stage == "server" ? limit : longest)) throw new Problem("slow", log);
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

    static void DeleteFolder(string folder) { Again(() => { if (Directory.Exists(folder)) Directory.Delete(folder, true); }); }

    static void CopyFolder(string source, string target)
    {
        // /XJ leaves out links. Robocopy reports success with any code below 8.
        int code = Start("robocopy.exe", "\"" + source + "\" \"" + target + "\" /E /XJ /COPY:DAT /DCOPY:DAT /R:2 /W:1 /NFL /NDL /NJH /NJS /NP").Item1;
        if (code >= 8) throw new Problem(machine.Free(target) < Spare / 4 ? "space" : "copy", "Cópia dos dados falhou (" + code + ").");
        var copied = Sizes(target);
        foreach (var file in Sizes(source))
        {
            long size;
            if (!copied.TryGetValue(file.Key, out size) || size != file.Value) throw new Problem("copy", "Cópia dos dados incompleta: " + file.Key);
        }
        Settle(target);
    }

    static void RestoreFolder(string saved, string cluster, bool keepFailed)
    {
        if (!File.Exists(Path.Combine(saved, "PG_VERSION"))) throw new Problem("copy", "Os dados guardados antes da atualização não estão completos.");
        // Left by an earlier try that was cut off.
        foreach (string folder in Directory.GetDirectories(Path.GetDirectoryName(cluster), "pg17.*"))
            if (Regex.IsMatch(folder, @"\.[0-9a-f]{32}$")) DeleteFolder(folder);
        string fresh = cluster + "." + Guid.NewGuid().ToString("N"), failed = fresh + ".failed";
        try { CopyFolder(saved, fresh); }
        catch (Exception)
        {
            // Half a copy only takes the room that the next try needs.
            Tidy(fresh);
            throw;
        }
        if (Directory.Exists(cluster)) Again(() => Directory.Move(cluster, failed));
        Again(() => Directory.Move(fresh, cluster));
        if (!keepFailed) Tidy(failed);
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
        // An older setup does not know this file.
        try { File.Delete(Path.Combine(Root, "Primos.exe")); } catch (IOException) { } catch (UnauthorizedAccessException) { }
    }

    /// <summary>A stop or start in the middle of an update would look like a failed version.</summary>
    static void NotUpdating(string name)
    {
        var helper = Find(Updater(name));
        // A setup opened by hand has no helper, but keeps its list of steps open. One left by a power failure is settled by the start.
        bool installing = File.Exists(Path.Combine(Root, "update-steps.txt")) && !Journal.Interrupted(Root);
        if (installing || (helper != null && helper.Status != ServiceControllerStatus.Stopped)) throw new Exception("Uma atualização está em andamento.");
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
        /// <summary>The version last checked, to be named when something fails later.</summary>
        public static string Offered = "";

        static string Field(string json, string name)
        {
            var match = Regex.Match(json, "\"" + name + "\":\\s*\"([^\"\\\\]+)\"");
            if (!match.Success) throw new Problem("damaged", "Versão publicada incompleta.");
            return match.Groups[1].Value;
        }

        /// <summary>Checks the setup, or with changes the list of files in its place.</summary>
        public static Release Verify(string folder, bool changes)
        {
            string keyFile = Path.Combine(Folder, "release-key.xml");
            if (!System.IO.File.Exists(keyFile)) throw new Exception("Este Primos não tem a chave de atualizações.");
            byte[] manifest = System.IO.File.ReadAllBytes(Path.Combine(folder, "latest.json"));
            byte[] signature = Convert.FromBase64String(System.IO.File.ReadAllText(Path.Combine(folder, "latest.sig")).Trim());
            using (var key = new RSACryptoServiceProvider())
            {
                key.PersistKeyInCsp = false;
                key.FromXmlString(System.IO.File.ReadAllText(keyFile));
                if (!key.VerifyData(manifest, "SHA256", signature)) throw new Problem("signature", "Assinatura inválida.");
            }
            string json = Encoding.UTF8.GetString(manifest);
            var release = new Release { Version = Field(json, "version"), File = Field(json, "file") };
            if (!Regex.IsMatch(release.Version, @"^\d+\.\d+\.\d+$") || !Regex.IsMatch(release.File, @"^\w+-Setup-[\d.]+\.exe$")) throw new Problem("signature", "Versão publicada inválida.");
            Offered = release.Version;
            if (Sum(Path.Combine(folder, changes ? ListName : release.File)) != Field(json, changes ? "indexSha256" : "sha256")) throw new Problem("damaged", "O arquivo baixado não confere.");
            return release;
        }
    }

    // ---- Updates of only the changed files ----

    /// <summary>In each version folder: every file of that version. Written by scripts/pack.ts.</summary>
    const string ListName = "files.txt";

    static string Sum(string file)
    {
        using (var stream = File.OpenRead(file))
        using (var hash = new SHA256Cng())
            return BitConverter.ToString(hash.ComputeHash(stream)).Replace("-", "").ToLowerInvariant();
    }

    /// <summary>Path, SHA-256 and size of each file.</summary>
    static List<Tuple<string, string, long>> ReadList(string folder)
    {
        var files = new List<Tuple<string, string, long>>();
        foreach (string line in File.ReadAllLines(Path.Combine(folder, ListName)))
        {
            var match = Regex.Match(line, @"^([0-9a-f]{64}) (\d+) \d+ \d+ ([^:\\]+)$");
            if (!match.Success || Regex.IsMatch(match.Groups[3].Value, @"(^|/)(\.\.?)?(/|$)")) throw new Problem("damaged", "Lista de arquivos inválida.");
            files.Add(Tuple.Create(match.Groups[3].Value.Replace('/', '\\'), match.Groups[1].Value, long.Parse(match.Groups[2].Value)));
        }
        return files;
    }

    /// <summary>
    /// Puts the new version together from the downloaded files and those of this version, while Primos stays open. Every file is
    /// checked against the signed list: a downloaded one after it was copied, since the Primos account can write to the original.
    /// Returns the new version's folder.
    /// </summary>
    internal static string Assemble(string source, string work)
    {
        File.Copy(Path.Combine(source, ListName), Path.Combine(work, ListName));
        var release = Release.Verify(work, true);
        NewerOnly(release);
        var own = new Dictionary<string, string>();
        foreach (var file in ReadList(Folder)) own[file.Item2] = Path.Combine(Folder, file.Item1);
        string fresh = Path.Combine(work, "version"), target = Path.Combine(Root, "versions", release.Version);
        var files = ReadList(work);
        long room = Spare, all = 0, done = 0;
        foreach (var file in files) { all += file.Item3; if (!own.ContainsKey(file.Item2) || !Shared(file.Item1)) room += file.Item3; }
        if (machine.Free(Root) < room) throw new Problem("space", "Falta espaço livre no disco. Libere pelo menos " + Math.Ceiling(room / 1073741824.0) + " GB e tente de novo.");
        int told = -1;
        // Part of the processor stays free for the restaurant, which is still working.
        var few = new ParallelOptions { MaxDegreeOfParallelism = Math.Max(1, Math.Min(4, Environment.ProcessorCount / 2)) };
        try
        {
            Parallel.ForEach(files, few, file =>
            {
                string from, to = Path.Combine(fresh, file.Item1);
                bool installed = own.TryGetValue(file.Item2, out from);
                if (!installed) from = Path.Combine(source, "files", file.Item2);
                if (!File.Exists(from) || new FileInfo(from).Length != file.Item3) throw new Problem("damaged", "Um arquivo não confere: " + file.Item1);
                Directory.CreateDirectory(Path.GetDirectoryName(to));
                Again(() => { if (!installed || !Shared(from) || !CreateHardLink(to, from, IntPtr.Zero)) File.Copy(from, to, true); });
                string sum = "";
                Again(() => sum = Sum(to));
                if (sum != file.Item2) throw new Problem("damaged", "Um arquivo não confere: " + file.Item1);
                int percent = (int)(Interlocked.Add(ref done, file.Item3) * 100 / Math.Max(1, all)), last = told;
                if (percent > last && Interlocked.CompareExchange(ref told, percent, last) == last) Progress("assembling " + percent);
            });
        }
        catch (AggregateException error) { throw new Problem(CauseOf(error.InnerException), error.InnerException.Message); }
        File.Copy(Path.Combine(work, ListName), Path.Combine(fresh, ListName));
        // Left by an earlier try that did not start. In one move, so a version folder is never half filled.
        CloseTrays(target);
        DeleteFolder(target);
        Again(() => Directory.Move(fresh, target));
        return target;
    }

    [DllImport("kernel32.dll", CharSet = CharSet.Unicode, SetLastError = true)]
    static extern bool CreateHardLink(string link, string file, IntPtr reserved);

    /// <summary>
    /// The same file in both versions, which nothing writes to. Besides the copying, this spares the antivirus from reading
    /// thousands of files again when the new version first opens them. Windows does not remove a program in use by any of its
    /// names, so those are copied, or an older version could not be deleted.
    /// </summary>
    static bool Shared(string file) { return !Regex.IsMatch(file, @"\.(exe|dll|node)$", RegexOptions.IgnoreCase); }

    static void NewerOnly(Release release)
    {
        if (new Version(release.Version) <= new Version(Path.GetFileName(Folder))) throw new Problem("older", "A versão " + release.Version + " não é mais nova.");
    }

    class UpdaterService : ServiceBase
    {
        readonly string name, home;
        public UpdaterService(string name, string home) { this.name = name; this.home = home; ServiceName = Updater(name); }

        protected override void OnStart(string[] args)
        {
            // Asked by the Primos service, which only knows that something is unfinished. Never installs a download.
            bool repair = args.Length > 0 && args[0] == "recover";
            new Thread(() => { try { if (!Resume() && !repair) Update(); if (repair) WriteShortcut(home); } catch (Exception) { } Stop(); }).Start();
        }

        /// <summary>Whether an update that was cut off had to be settled first.</summary>
        bool Resume()
        {
            if (!Journal.Interrupted(Root)) return false;
            using (Alone())
            using (var journal = Journal.Resume(Root))
            {
                if (journal == null) return false;
                try { Recover(name, home, journal); }
                catch (Exception error)
                {
                    Report(new Outcome { From = Path.GetFileName(journal.Previous), Kind = "closed", Cause = CauseOf(error),
                        Problem = "A atualização foi interrompida e não pôde ser desfeita. " + error.Message });
                }
                return true;
            }
        }

        void Update()
        {
            string current = Path.GetFileName(Folder), before = LastReport(), problem = "", cause = "";
            string work = Path.Combine(Root, "update"), source = Path.Combine(home, "updates");
            try
            {
                Progress("checking");
                // Check a private copy: the Primos account can write to the original until the last moment.
                DeleteFolder(work);
                Directory.CreateDirectory(work);
                foreach (string file in new[] { "latest.json", "latest.sig" }) File.Copy(Path.Combine(source, file), Path.Combine(work, file));
                int code;
                if (File.Exists(Path.Combine(source, ListName)))
                {
                    string folder = Assemble(source, work);
                    Progress("switching");
                    // The new version switches to itself, as it does when a setup runs it.
                    code = Start(Path.Combine(folder, "PrimosService.exe"), "install " + name + " \"" + home + "\"").Item1 == 0 ? 0 : 10;
                }
                else
                {
                    foreach (string file in Directory.GetFiles(source, name + "-Setup-*.exe")) File.Copy(file, Path.Combine(work, Path.GetFileName(file)));
                    var release = Release.Verify(work, false);
                    NewerOnly(release);
                    Progress("switching");
                    code = Start(Path.Combine(work, release.File), "/VERYSILENT /SUPPRESSMSGBOXES /NORESTART").Item1;
                }
                if (Resume()) return; // The setup itself was ended halfway.
                // 10 is the setup's own code for "copied, but did not start". Any other one means nothing was switched.
                if (code != 0) { cause = code == 10 ? "start" : "setup"; problem = code == 10 ? "A versão nova não iniciou." : "A instalação falhou (" + code + ")."; }
            }
            catch (Exception error) { problem = error.Message; cause = CauseOf(error); }
            finally
            {
                Progress(null);
                Tidy(work);
            }
            try { if (Find(name).Status == ServiceControllerStatus.Stopped) StartService(name); } catch (Exception) { }
            // The install step tells its own result, which knows more.
            if (LastReport() == before) Report(new Outcome { From = current, To = Release.Offered, Kind = problem == "" ? "updated" : "failed", Cause = cause, Problem = problem });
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

    internal static string Address(string home)
    {
        string file = Path.Combine(home, "config.json");
        if (!File.Exists(file)) return null;
        var port = Regex.Match(File.ReadAllText(file), "\"apiPort\":\\s*(\\d+)");
        return port.Success ? "http://127.0.0.1:" + port.Groups[1].Value : null;
    }

    internal class Answer
    {
        public string Version;
        /// <summary>Everything works, but it takes no orders until the installer lets it: see server/trial.ts.</summary>
        public bool Trial;
    }

    /// <summary>What answers for this data folder, or null.</summary>
    static Answer Ask(string home)
    {
        try
        {
            string address = Address(home);
            if (address == null) return null;
            var request = (HttpWebRequest)WebRequest.Create(address + "/api/health");
            request.Timeout = 3000;
            request.Proxy = null;
            WebResponse response;
            try { response = request.GetResponse(); }
            catch (WebException error) { if (error.Response == null) return null; response = error.Response; }
            using (response)
            using (var reader = new StreamReader(response.GetResponseStream()))
            {
                bool trial = ((HttpWebResponse)response).StatusCode != HttpStatusCode.OK;
                var match = Regex.Match(reader.ReadToEnd(), (trial ? "\"trial\":true.*" : "") + "\"database\":\"connected\".*\"version\":\"([^\"]+)\"");
                return match.Success ? new Answer { Version = match.Groups[1].Value, Trial = trial } : null;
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
