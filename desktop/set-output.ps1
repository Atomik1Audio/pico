# Makes the first active playback device whose name matches -Pattern the Windows
# default (console, multimedia and communications). Prints the device name.
param([Parameter(Mandatory = $true)][string]$Pattern)
$ErrorActionPreference = "Stop"

Add-Type -TypeDefinition @"
using System;
using System.Runtime.InteropServices;

[StructLayout(LayoutKind.Sequential)]
public struct PROPERTYKEY { public Guid fmtid; public int pid; }

[StructLayout(LayoutKind.Sequential)]
public struct PROPVARIANT { public ushort vt; public ushort r1, r2, r3; public IntPtr p; public IntPtr p2; }

[ComImport, Guid("886d8eeb-8cf2-4446-8d02-cdba1dbdcf99"), InterfaceType(ComInterfaceType.InterfaceIsIUnknown)]
public interface IPropertyStore {
  int GetCount(out int c);
  int GetAt(int i, out PROPERTYKEY k);
  int GetValue(ref PROPERTYKEY k, out PROPVARIANT v);
}

[ComImport, Guid("D666063F-1587-4E43-81F1-B948E807363F"), InterfaceType(ComInterfaceType.InterfaceIsIUnknown)]
public interface IMMDevice {
  int Activate(ref Guid iid, int ctx, IntPtr p, [MarshalAs(UnmanagedType.IUnknown)] out object o);
  int OpenPropertyStore(int access, out IPropertyStore store);
  int GetId([MarshalAs(UnmanagedType.LPWStr)] out string id);
  int GetState(out int state);
}

[ComImport, Guid("0BD7A1BE-7A1A-44DB-8397-CC5392387B5E"), InterfaceType(ComInterfaceType.InterfaceIsIUnknown)]
public interface IMMDeviceCollection {
  int GetCount(out int c);
  int Item(int i, out IMMDevice d);
}

[ComImport, Guid("A95664D2-9614-4F35-A746-DE8DB63617E6"), InterfaceType(ComInterfaceType.InterfaceIsIUnknown)]
public interface IMMDeviceEnumerator {
  int EnumAudioEndpoints(int flow, int mask, out IMMDeviceCollection c);
}

[ComImport, Guid("BCDE0395-E52F-467C-8E3D-C4579291692E")] public class MMDeviceEnumerator {}

[ComImport, Guid("f8679f50-850a-41cf-9c72-430f290290c8"), InterfaceType(ComInterfaceType.InterfaceIsIUnknown)]
public interface IPolicyConfig {
  int GetMixFormat(IntPtr a, IntPtr b);
  int GetDeviceFormat(IntPtr a, int b, IntPtr c);
  int ResetDeviceFormat(IntPtr a);
  int SetDeviceFormat(IntPtr a, IntPtr b, IntPtr c);
  int GetProcessingPeriod(IntPtr a, int b, IntPtr c, IntPtr d);
  int SetProcessingPeriod(IntPtr a, IntPtr b);
  int GetShareMode(IntPtr a, IntPtr b);
  int SetShareMode(IntPtr a, IntPtr b);
  int GetPropertyValue(IntPtr a, IntPtr b, IntPtr c);
  int SetPropertyValue(IntPtr a, IntPtr b, IntPtr c);
  int SetDefaultEndpoint([MarshalAs(UnmanagedType.LPWStr)] string id, int role);
}

[ComImport, Guid("870af99c-171d-4f9e-af0d-e63df40c2bc9")] public class PolicyConfigClient {}

public static class AtomikAudio {
  public static string[][] Outputs() {
    var en = (IMMDeviceEnumerator)new MMDeviceEnumerator();
    IMMDeviceCollection col; Marshal.ThrowExceptionForHR(en.EnumAudioEndpoints(0, 1, out col));
    int n; col.GetCount(out n);
    var res = new string[n][];
    var key = new PROPERTYKEY { fmtid = new Guid("a45c254e-df1c-4efd-8020-67d146a850e0"), pid = 14 };
    for (int i = 0; i < n; i++) {
      IMMDevice d; col.Item(i, out d);
      string id; d.GetId(out id);
      IPropertyStore ps; d.OpenPropertyStore(0, out ps);
      PROPVARIANT v; ps.GetValue(ref key, out v);
      res[i] = new[] { id, v.p != IntPtr.Zero ? Marshal.PtrToStringUni(v.p) : id };
    }
    return res;
  }
  public static void SetDefault(string id) {
    var pc = (IPolicyConfig)new PolicyConfigClient();
    for (int role = 0; role < 3; role++) Marshal.ThrowExceptionForHR(pc.SetDefaultEndpoint(id, role));
  }
}
"@

$outs = [AtomikAudio]::Outputs()
$hit = $outs | Where-Object { $_[1] -match $Pattern } | Select-Object -First 1
if (-not $hit) {
  [Console]::Error.WriteLine("No playback device matches '$Pattern'. Found: " + (($outs | ForEach-Object { $_[1] }) -join "; "))
  exit 2
}
[AtomikAudio]::SetDefault($hit[0])
Write-Output $hit[1]
