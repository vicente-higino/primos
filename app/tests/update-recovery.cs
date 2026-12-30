// Runs the installer's own steps without an administrator, for tests/update-recovery.integration.ts, which plays the part of
// Windows Services over HTTP. Compiled together with installer/PrimosService.cs.
// Usage: UpdateRecovery.exe install|recover <service name> <data folder>
//        UpdateRecovery.exe assemble <download folder> <work folder>
using System;
using System.Net;

class UpdateRecovery : PrimosService.Machine
{
    static readonly string windows = Environment.GetEnvironmentVariable("PRIMOS_TEST_WINDOWS");

    static string Ask(string verb, string value = "")
    {
        var request = (HttpWebRequest)WebRequest.Create(windows + verb + "?value=" + Uri.EscapeDataString(value));
        request.Proxy = null;
        request.Timeout = 120000;
        using (var response = request.GetResponse())
        using (var reader = new System.IO.StreamReader(response.GetResponseStream())) return reader.ReadToEnd();
    }

    public override string Installed(string name) { string folder = Ask("installed"); return folder == "" ? null : folder; }
    public override void Register(string name, string home, string folder) { Ask("register", folder); }
    /// <summary>A full disk, when the test asks for one.</summary>
    public override long Free(string folder) { string free = Ask("free"); return free == "" ? base.Free(folder) : long.Parse(free); }
    public override void Protect(string name, string home) { }
    public override void Close(string folder) { Ask("close"); }
    public override void Start(string name) { Ask("start"); }
    public override void Stop(string name) { Ask("stop"); }
    public override void Shortcuts(string name) { }
    public override bool Stopped(string name) { return Ask("stopped") == "yes"; }
    public override void List(string name, string version) { Ask("list", version); }

    static int Main(string[] args)
    {
        Console.OutputEncoding = System.Text.Encoding.UTF8;
        PrimosService.machine = new UpdateRecovery();
        try
        {
            if (args[0] == "assemble") { Console.WriteLine(PrimosService.Assemble(args[1], args[2])); return 0; }
            if (args[0] == "install") { PrimosService.Install(args[1], args[2]); return 0; }
            using (var journal = PrimosService.Journal.Resume(PrimosService.Root))
            {
                if (journal == null) return 3;
                Console.WriteLine(PrimosService.Recover(args[1], args[2], journal));
                return 0;
            }
        }
        catch (Exception error) { Console.WriteLine(error.Message); return 1; }
    }
}
