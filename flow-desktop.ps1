$ErrorActionPreference = 'Stop'
try {
Add-Type -AssemblyName UIAutomationClient, UIAutomationTypes, WindowsBase
Add-Type @'
using System;
using System.Runtime.InteropServices;
public static class BarzajMouse {
    [StructLayout(LayoutKind.Sequential)]
    public struct POINT { public int X; public int Y; }
    [DllImport("user32.dll")] public static extern IntPtr GetForegroundWindow();
    [DllImport("user32.dll")] public static extern IntPtr WindowFromPoint(POINT point);
    [DllImport("user32.dll")] public static extern IntPtr GetAncestor(IntPtr h, uint flags);
    [DllImport("user32.dll")] public static extern bool SetProcessDPIAware();
    [DllImport("user32.dll")] public static extern bool SetCursorPos(int x, int y);
    [DllImport("user32.dll")] public static extern bool GetCursorPos(out POINT point);
    [DllImport("user32.dll")] public static extern void mouse_event(uint flags, uint dx, uint dy, uint data, UIntPtr extra);
}
'@
[void][BarzajMouse]::SetProcessDPIAware()
$foreground = [BarzajMouse]::GetForegroundWindow()
if ($foreground -eq [IntPtr]::Zero) { throw 'No hay una ventana de navegador activa.' }
$window = [System.Windows.Automation.AutomationElement]::FromHandle($foreground)
$browser = Get-Process -Id $window.Current.ProcessId
if ($browser.ProcessName -notin 'msedge','chrome') { throw 'Edge o Chrome debe estar en primer plano.' }

function FindByType($element, $type) {
    $condition = [System.Windows.Automation.PropertyCondition]::new(
        [System.Windows.Automation.AutomationElement]::ControlTypeProperty, $type)
    $element.FindAll([System.Windows.Automation.TreeScope]::Descendants,$condition)
}

$addresses = @(FindByType $window ([System.Windows.Automation.ControlType]::Edit) | Where-Object {
    $_.Current.AutomationId -eq 'addressEditBox' -or $_.Current.Name -match '^(Address and search bar|Barra de direcciones y de búsqueda|Barra de direcciones y búsqueda|Address bar|Barra de direcciones)$'
})
$addressMatches = @($addresses | Where-Object {
    $value = $null
    $_.TryGetCurrentPattern([System.Windows.Automation.ValuePattern]::Pattern,[ref]$value) -and
        $value.Current.Value -match ('^(https://)?flow\.google\.com/project/' + [regex]::Escape($env:BARZAJ_FLOW_PROJECT) + '/?([?#].*)?$')
})
if ($addressMatches.Count -ne 1) { throw 'Windows no pudo verificar la dirección del proyecto de Flow activo.' }

$labels = @('Iniciar generación','Start generation','Generate')
if ($env:BARZAJ_FLOW_LABEL) { $labels = @($env:BARZAJ_FLOW_LABEL) }
$buttons = @(FindByType $window ([System.Windows.Automation.ControlType]::Button) | Where-Object {
    $_.Current.IsEnabled -and !$_.Current.IsOffscreen -and
        $_.Current.Name -in $labels
})
if ($buttons.Count -ne 1) { throw 'Windows no identificó una única flecha de generación habilitada en Flow.' }
$point = [System.Windows.Point]::new()
if (!$buttons[0].TryGetClickablePoint([ref]$point)) { throw 'La flecha de Flow está cubierta o fuera de pantalla.' }
$target = [BarzajMouse+POINT]::new()
$target.X = [int]$point.X
$target.Y = [int]$point.Y
if ([BarzajMouse]::GetForegroundWindow() -ne $foreground -or
    [BarzajMouse]::GetAncestor([BarzajMouse]::WindowFromPoint($target),2) -ne $foreground) {
    throw 'Cambió la ventana activa. No se realizó el clic.'
}
if (![BarzajMouse]::SetCursorPos($target.X,$target.Y)) { throw 'Windows no pudo mover el cursor a la flecha.' }
$cursor = [BarzajMouse+POINT]::new()
if (![BarzajMouse]::GetCursorPos([ref]$cursor) -or $cursor.X -ne $target.X -or $cursor.Y -ne $target.Y -or
    [BarzajMouse]::GetForegroundWindow() -ne $foreground) { throw 'El cursor o la ventana cambió antes del clic.' }
} catch {
    [Console]::Out.WriteLine('BARZAJ_CLICK_NOT_SENT')
    exit 42
}
[BarzajMouse]::mouse_event(2,0,0,0,[UIntPtr]::Zero)
[BarzajMouse]::mouse_event(4,0,0,0,[UIntPtr]::Zero)
