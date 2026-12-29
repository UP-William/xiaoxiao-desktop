using System;
using System.Collections.Generic;
using System.Diagnostics;
using System.Globalization;
using System.IO;
using System.Runtime.InteropServices;
using System.Text;
using System.Threading;

internal static class SysHelper
{
    private const int PROCESS_QUERY_INFORMATION = 0x0400;
    private const int PROCESS_QUERY_LIMITED_INFORMATION = 0x1000;
    private const int PROCESS_SET_QUOTA = 0x0100;
    private const int DWMWA_CLOAKED = 14;

    private delegate bool EnumWindowsProc(IntPtr hWnd, IntPtr lParam);

    [StructLayout(LayoutKind.Sequential)]
    private struct FILETIME
    {
        public uint dwLowDateTime;
        public uint dwHighDateTime;
    }

    [StructLayout(LayoutKind.Sequential)]
    private struct MEMORYSTATUSEX
    {
        public uint dwLength;
        public uint dwMemoryLoad;
        public ulong ullTotalPhys;
        public ulong ullAvailPhys;
        public ulong ullTotalPageFile;
        public ulong ullAvailPageFile;
        public ulong ullTotalVirtual;
        public ulong ullAvailVirtual;
        public ulong ullAvailExtendedVirtual;
    }

    [StructLayout(LayoutKind.Sequential)]
    private struct LASTINPUTINFO
    {
        public uint cbSize;
        public uint dwTime;
    }

    private sealed class WindowInfo
    {
        public uint Pid;
        public string Name;
        public string Display;
        public string Title;
        public string Path;
    }

    private sealed class MemoryInfo
    {
        public ulong Total;
        public ulong Available;
        public ulong Used;
        public double Percent;
    }

    private sealed class DiskInfo
    {
        public string Root;
        public ulong Total;
        public ulong Free;
        public double Percent;
    }

    [DllImport("user32.dll")]
    private static extern IntPtr GetForegroundWindow();

    [DllImport("user32.dll", CharSet = CharSet.Unicode, SetLastError = true)]
    private static extern int GetWindowText(IntPtr hWnd, StringBuilder lpString, int nMaxCount);

    [DllImport("user32.dll", CharSet = CharSet.Unicode)]
    private static extern int GetWindowTextLength(IntPtr hWnd);

    [DllImport("user32.dll")]
    private static extern uint GetWindowThreadProcessId(IntPtr hWnd, out uint lpdwProcessId);

    [DllImport("user32.dll")]
    private static extern bool GetLastInputInfo(ref LASTINPUTINFO plii);

    [DllImport("kernel32.dll")]
    private static extern uint GetTickCount();

    [DllImport("kernel32.dll")]
    private static extern bool GetSystemTimes(out FILETIME idle, out FILETIME kernel, out FILETIME user);

    [DllImport("kernel32.dll", CharSet = CharSet.Auto, SetLastError = true)]
    private static extern bool GlobalMemoryStatusEx(ref MEMORYSTATUSEX lpBuffer);

    [DllImport("user32.dll")]
    private static extern bool EnumWindows(EnumWindowsProc lpEnumFunc, IntPtr lParam);

    [DllImport("user32.dll")]
    private static extern bool IsWindowVisible(IntPtr hWnd);

    [DllImport("dwmapi.dll")]
    private static extern int DwmGetWindowAttribute(IntPtr hwnd, int dwAttribute, out int pvAttribute, int cbAttribute);

    [DllImport("psapi.dll", SetLastError = true)]
    private static extern bool EmptyWorkingSet(IntPtr hProcess);

    [DllImport("kernel32.dll", SetLastError = true)]
    private static extern IntPtr OpenProcess(uint dwDesiredAccess, bool bInheritHandle, uint dwProcessId);

    [DllImport("kernel32.dll", SetLastError = true)]
    private static extern bool CloseHandle(IntPtr hObject);

    private static ulong previousIdle;
    private static ulong previousKernel;
    private static ulong previousUser;
    private static bool hasCpuBaseline;

    private static int Main(string[] args)
    {
        try
        {
            Console.OutputEncoding = new UTF8Encoding(false);
        }
        catch
        {
        }

        string mode = args.Length > 0 ? args[0].ToLowerInvariant() : "snapshot";
        if (mode == "watch")
        {
            int interval = 1000;
            if (args.Length > 1)
            {
                int parsed;
                if (int.TryParse(args[1], NumberStyles.Integer, CultureInfo.InvariantCulture, out parsed) && parsed >= 200)
                {
                    interval = parsed;
                }
            }
            CaptureCpuBaseline();
            Thread.Sleep(450);
            while (true)
            {
                try
                {
                    WriteLine(BuildSnapshot());
                }
                catch (Exception ex)
                {
                    WriteLine("{\"error\":" + JsonString(ex.Message) + "}");
                }
                Thread.Sleep(interval);
            }
        }
        else if (mode == "optimize")
        {
            try
            {
                WriteLine(OptimizeMemory());
            }
            catch (Exception ex)
            {
                WriteLine("{\"ok\":false,\"error\":" + JsonString(ex.Message) + "}");
            }
        }
        else if (mode == "snapshot")
        {
            CaptureCpuBaseline();
            Thread.Sleep(450);
            try
            {
                WriteLine(BuildSnapshot());
            }
            catch (Exception ex)
            {
                WriteLine("{\"error\":" + JsonString(ex.Message) + "}");
            }
        }
        else
        {
            WriteLine("{\"error\":\"unknown mode\"}");
        }
        return 0;
    }

    private static void WriteLine(string text)
    {
        Console.WriteLine(text);
        Console.Out.Flush();
    }

    private static void CaptureCpuBaseline()
    {
        FILETIME idle;
        FILETIME kernel;
        FILETIME user;
        if (!GetSystemTimes(out idle, out kernel, out user))
        {
            return;
        }
        previousIdle = ToUInt64(idle);
        previousKernel = ToUInt64(kernel);
        previousUser = ToUInt64(user);
        hasCpuBaseline = true;
    }

    private static double ReadCpu()
    {
        FILETIME idle;
        FILETIME kernel;
        FILETIME user;
        if (!GetSystemTimes(out idle, out kernel, out user))
        {
            return 0;
        }
        ulong idleNow = ToUInt64(idle);
        ulong kernelNow = ToUInt64(kernel);
        ulong userNow = ToUInt64(user);
        if (!hasCpuBaseline)
        {
            previousIdle = idleNow;
            previousKernel = kernelNow;
            previousUser = userNow;
            hasCpuBaseline = true;
            return 0;
        }
        ulong idleDelta = idleNow - previousIdle;
        ulong kernelDelta = kernelNow - previousKernel;
        ulong userDelta = userNow - previousUser;
        previousIdle = idleNow;
        previousKernel = kernelNow;
        previousUser = userNow;
        ulong total = kernelDelta + userDelta;
        if (total == 0)
        {
            return 0;
        }
        double busy = (double)kernelDelta + (double)userDelta - (double)idleDelta;
        if (busy < 0)
        {
            busy = 0;
        }
        double percent = busy / (double)total * 100.0;
        if (percent > 100.0)
        {
            percent = 100.0;
        }
        return percent;
    }

    private static ulong ToUInt64(FILETIME time)
    {
        return ((ulong)time.dwHighDateTime << 32) | time.dwLowDateTime;
    }

    private static MemoryInfo ReadMemory()
    {
        MEMORYSTATUSEX status = new MEMORYSTATUSEX();
        status.dwLength = (uint)Marshal.SizeOf(typeof(MEMORYSTATUSEX));
        if (!GlobalMemoryStatusEx(ref status))
        {
            return new MemoryInfo();
        }
        MemoryInfo info = new MemoryInfo();
        info.Total = status.ullTotalPhys;
        info.Available = status.ullAvailPhys;
        info.Used = status.ullTotalPhys > status.ullAvailPhys ? status.ullTotalPhys - status.ullAvailPhys : 0;
        info.Percent = status.ullTotalPhys > 0 ? (double)info.Used / (double)status.ullTotalPhys * 100.0 : 0;
        return info;
    }

    private static DiskInfo ReadDisk()
    {
        DiskInfo info = new DiskInfo();
        try
        {
            string root = Path.GetPathRoot(Environment.SystemDirectory);
            if (string.IsNullOrEmpty(root))
            {
                root = "C:\\";
            }
            DriveInfo drive = new DriveInfo(root);
            info.Root = root;
            info.Total = (ulong)drive.TotalSize;
            info.Free = (ulong)drive.TotalFreeSpace;
            info.Percent = info.Total > 0 ? (double)(info.Total - info.Free) / (double)info.Total * 100.0 : 0;
        }
        catch
        {
            info.Root = "";
        }
        return info;
    }

    private static uint ReadIdleMilliseconds()
    {
        LASTINPUTINFO last = new LASTINPUTINFO();
        last.cbSize = (uint)Marshal.SizeOf(typeof(LASTINPUTINFO));
        if (!GetLastInputInfo(ref last))
        {
            return 0;
        }
        uint now = GetTickCount();
        return unchecked(now - last.dwTime);
    }

    private static string BuildSnapshot()
    {
        MemoryInfo memory = ReadMemory();
        DiskInfo disk = ReadDisk();
        double cpu = ReadCpu();
        uint idle = ReadIdleMilliseconds();
        WindowInfo active = ReadActiveWindow();
        List<WindowInfo> windows = ReadWindows();
        List<string> running = ReadRunningNames();
        long now = (long)(DateTime.UtcNow - new DateTime(1970, 1, 1, 0, 0, 0, DateTimeKind.Utc)).TotalMilliseconds;

        StringBuilder sb = new StringBuilder(2048);
        sb.Append("{\"now\":").Append(now);
        sb.Append(",\"active\":");
        if (active == null)
        {
            sb.Append("null");
        }
        else
        {
            AppendWindow(sb, active);
        }
        sb.Append(",\"idleMs\":").Append(idle);
        sb.Append(",\"cpu\":").Append(cpu.ToString("0.0", CultureInfo.InvariantCulture));
        sb.Append(",\"memory\":{\"total\":").Append(memory.Total);
        sb.Append(",\"available\":").Append(memory.Available);
        sb.Append(",\"used\":").Append(memory.Used);
        sb.Append(",\"percent\":").Append(memory.Percent.ToString("0.00", CultureInfo.InvariantCulture)).Append("}");
        sb.Append(",\"disk\":{\"root\":").Append(JsonString(disk.Root));
        sb.Append(",\"total\":").Append(disk.Total);
        sb.Append(",\"free\":").Append(disk.Free);
        sb.Append(",\"percent\":").Append(disk.Percent.ToString("0.00", CultureInfo.InvariantCulture)).Append("}");
        sb.Append(",\"windows\":[");
        for (int i = 0; i < windows.Count; i++)
        {
            if (i > 0) sb.Append(",");
            AppendWindow(sb, windows[i]);
        }
        sb.Append("],\"running\":[");
        for (int i = 0; i < running.Count; i++)
        {
            if (i > 0) sb.Append(",");
            sb.Append(JsonString(running[i]));
        }
        sb.Append("]}");
        return sb.ToString();
    }

    private static void AppendWindow(StringBuilder sb, WindowInfo info)
    {
        sb.Append("{\"pid\":").Append(info.Pid);
        sb.Append(",\"name\":").Append(JsonString(info.Name ?? ""));
        sb.Append(",\"display\":").Append(JsonString(info.Display ?? ""));
        sb.Append(",\"title\":").Append(JsonString(info.Title ?? ""));
        sb.Append(",\"path\":").Append(JsonString(info.Path ?? ""));
        sb.Append("}");
    }

    private static WindowInfo ReadActiveWindow()
    {
        IntPtr hwnd = GetForegroundWindow();
        if (hwnd == IntPtr.Zero)
        {
            return null;
        }
        uint pid;
        GetWindowThreadProcessId(hwnd, out pid);
        if (pid == 0)
        {
            return null;
        }
        int length = GetWindowTextLength(hwnd);
        StringBuilder titleBuilder = new StringBuilder(Math.Max(1, length + 1));
        GetWindowText(hwnd, titleBuilder, titleBuilder.Capacity);
        WindowInfo info = ReadProcessInfo(pid);
        info.Title = titleBuilder.ToString();
        return info;
    }

    private static List<WindowInfo> ReadWindows()
    {
        Dictionary<uint, WindowInfo> seen = new Dictionary<uint, WindowInfo>();
        EnumWindowsProc callback = delegate(IntPtr hwnd, IntPtr lParam)
        {
            if (!IsWindowVisible(hwnd))
            {
                return true;
            }
            int cloaked = 0;
            try
            {
                if (DwmGetWindowAttribute(hwnd, DWMWA_CLOAKED, out cloaked, sizeof(int)) == 0 && cloaked != 0)
                {
                    return true;
                }
            }
            catch
            {
            }
            int length = GetWindowTextLength(hwnd);
            if (length <= 0)
            {
                return true;
            }
            uint pid;
            GetWindowThreadProcessId(hwnd, out pid);
            if (pid == 0 || seen.ContainsKey(pid))
            {
                return true;
            }
            StringBuilder titleBuilder = new StringBuilder(Math.Max(1, length + 1));
            GetWindowText(hwnd, titleBuilder, titleBuilder.Capacity);
            string title = titleBuilder.ToString();
            if (string.IsNullOrEmpty(title))
            {
                return true;
            }
            try
            {
                WindowInfo info = ReadProcessInfo(pid);
                info.Title = title;
                seen[pid] = info;
            }
            catch
            {
            }
            return true;
        };
        EnumWindows(callback, IntPtr.Zero);
        return new List<WindowInfo>(seen.Values);
    }

    private static List<string> ReadRunningNames()
    {
        HashSet<string> names = new HashSet<string>(StringComparer.OrdinalIgnoreCase);
        Process[] processes = Process.GetProcesses();
        for (int i = 0; i < processes.Length; i++)
        {
            try
            {
                string name = processes[i].ProcessName;
                if (!string.IsNullOrEmpty(name))
                {
                    names.Add(name);
                }
            }
            catch
            {
            }
            finally
            {
                try
                {
                    processes[i].Dispose();
                }
                catch
                {
                }
            }
        }
        List<string> list = new List<string>(names);
        list.Sort(StringComparer.OrdinalIgnoreCase);
        return list;
    }

    private static WindowInfo ReadProcessInfo(uint pid)
    {
        WindowInfo info = new WindowInfo();
        info.Pid = pid;
        info.Name = "";
        info.Display = "";
        info.Path = "";
        try
        {
            using (Process process = Process.GetProcessById((int)pid))
            {
                info.Name = process.ProcessName;
                try
                {
                    info.Path = process.MainModule.FileName;
                }
                catch
                {
                }
            }
        }
        catch
        {
        }
        info.Display = ReadDisplayName(info.Name, info.Path);
        return info;
    }

    private static string ReadDisplayName(string processName, string path)
    {
        if (!string.IsNullOrEmpty(path))
        {
            try
            {
                string description = FileVersionInfo.GetVersionInfo(path).FileDescription;
                if (!string.IsNullOrEmpty(description))
                {
                    return description.Trim();
                }
            }
            catch
            {
            }
        }
        if (string.IsNullOrEmpty(processName))
        {
            return "";
        }
        if (processName.Length == 1)
        {
            return processName.ToUpperInvariant();
        }
        return char.ToUpperInvariant(processName[0]) + processName.Substring(1);
    }

    private static string OptimizeMemory()
    {
        MemoryInfo before = ReadMemory();
        int trimmed = 0;
        int failed = 0;
        Process[] processes = Process.GetProcesses();
        for (int i = 0; i < processes.Length; i++)
        {
            IntPtr handle = IntPtr.Zero;
            try
            {
                handle = OpenProcess(PROCESS_QUERY_INFORMATION | PROCESS_QUERY_LIMITED_INFORMATION | PROCESS_SET_QUOTA, false, (uint)processes[i].Id);
                if (handle == IntPtr.Zero)
                {
                    failed++;
                    continue;
                }
                if (EmptyWorkingSet(handle))
                {
                    trimmed++;
                }
                else
                {
                    failed++;
                }
            }
            catch
            {
                failed++;
            }
            finally
            {
                if (handle != IntPtr.Zero)
                {
                    CloseHandle(handle);
                }
                try
                {
                    processes[i].Dispose();
                }
                catch
                {
                }
            }
        }
        Thread.Sleep(250);
        MemoryInfo after = ReadMemory();
        long released = 0;
        if (after.Available > before.Available)
        {
            released = (long)(after.Available - before.Available);
        }
        StringBuilder sb = new StringBuilder();
        sb.Append("{\"ok\":true,\"trimmed\":").Append(trimmed);
        sb.Append(",\"failed\":").Append(failed);
        sb.Append(",\"released\":").Append(released);
        sb.Append(",\"before\":{\"total\":").Append(before.Total);
        sb.Append(",\"available\":").Append(before.Available);
        sb.Append(",\"used\":").Append(before.Used);
        sb.Append(",\"percent\":").Append(before.Percent.ToString("0.00", CultureInfo.InvariantCulture)).Append("}");
        sb.Append(",\"after\":{\"total\":").Append(after.Total);
        sb.Append(",\"available\":").Append(after.Available);
        sb.Append(",\"used\":").Append(after.Used);
        sb.Append(",\"percent\":").Append(after.Percent.ToString("0.00", CultureInfo.InvariantCulture)).Append("}}");
        return sb.ToString();
    }

    private static string JsonString(string value)
    {
        if (value == null)
        {
            return "null";
        }
        StringBuilder sb = new StringBuilder(value.Length + 16);
        sb.Append('"');
        for (int i = 0; i < value.Length; i++)
        {
            char c = value[i];
            switch (c)
            {
                case '"':
                    sb.Append("\\\"");
                    break;
                case '\\':
                    sb.Append("\\\\");
                    break;
                case '\b':
                    sb.Append("\\b");
                    break;
                case '\f':
                    sb.Append("\\f");
                    break;
                case '\n':
                    sb.Append("\\n");
                    break;
                case '\r':
                    sb.Append("\\r");
                    break;
                case '\t':
                    sb.Append("\\t");
                    break;
                default:
                    if (c < 32)
                    {
                        sb.Append("\\u").Append(((int)c).ToString("x4", CultureInfo.InvariantCulture));
                    }
                    else
                    {
                        sb.Append(c);
                    }
                    break;
            }
        }
        sb.Append('"');
        return sb.ToString();
    }
}
