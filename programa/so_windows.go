package main

import (
	"io"
	"os"
	"os/exec"
	"path/filepath"
	"strings"
	"syscall"
	"unsafe"
)

var (
	user32   = syscall.NewLazyDLL("user32.dll")
	kernel32 = syscall.NewLazyDLL("kernel32.dll")
	shell32  = syscall.NewLazyDLL("shell32.dll")
)

func u16(s string) uintptr { p, _ := syscall.UTF16PtrFromString(s); return uintptr(unsafe.Pointer(p)) }

func cuadro(texto string, tipo uintptr) uintptr {
	r, _, _ := user32.NewProc("MessageBoxW").Call(0, u16(texto), u16("Pásalo · Paquetería personal de Crhis"), tipo|0x10000) // al frente
	return r
}
func avisar(t string) { cuadro(t, 0x30) }
func abrir(que string) {
	shell32.NewProc("ShellExecuteW").Call(0, u16("open"), u16(que), 0, 0, 1)
}

func libre(d string) int64 {
	var n uint64
	if r, _, _ := kernel32.NewProc("GetDiskFreeSpaceExW").Call(u16(d), uintptr(unsafe.Pointer(&n)), 0, 0); r == 0 {
		return -1
	}
	return int64(n)
}

func callado(nombre string, args ...string) error {
	c := exec.Command(nombre, args...)
	c.SysProcAttr = &syscall.SysProcAttr{HideWindow: true, CreationFlags: 0x08000000}
	return c.Run()
}

func destino() string { return filepath.Join(os.Getenv("LOCALAPPDATA"), "Pasalo", "Pasalo.exe") }

const claveReg = `HKCU\Software\Classes\pasalo`

// Primera vez: pregunta si se instala (copia, ícono en el escritorio y botón «Abrir» de la página).
// Devuelve true si otra copia quedó a cargo.
func preparar() bool {
	yo, err := os.Executable()
	if err != nil || strings.EqualFold(yo, destino()) {
		return false
	}
	_, e := os.Stat(destino())
	if e != nil && cuadro("¡Hola! Soy Marcelino.\n\n¿Instalo Pásalo en esta compu?\n\n• Pone el ícono del gatito en el escritorio\n• Deja que el botón «Abrir Pásalo» de la página funcione\n\nSi eliges No, se abre solo por esta vez.", 0x24) != 6 {
		return false
	}
	if copiar(yo, destino()) != nil {
		if e != nil {
			avisar("No pude instalarlo, pero lo abro por esta vez.")
			return false
		}
	}
	d := destino()
	mal := callado("reg", "add", claveReg, "/ve", "/d", "URL:Pasalo", "/f") != nil
	mal = callado("reg", "add", claveReg, "/v", "URL Protocol", "/d", "", "/f") != nil || mal
	mal = callado("reg", "add", claveReg+`\shell\open\command`, "/ve", "/d", `"`+d+`" abrir`, "/f") != nil || mal
	// La ruta viaja en una variable para no armar comandos con texto
	os.Setenv("PASALO_EXE", d)
	mal = callado("powershell", "-NoProfile", "-Command", `$s=New-Object -ComObject WScript.Shell; $a=$s.CreateShortcut([IO.Path]::Combine([Environment]::GetFolderPath('Desktop'),'Pasalo.lnk')); $a.TargetPath=$env:PASALO_EXE; $a.Description='Paqueteria personal de Crhis'; $a.Save()`) != nil || mal
	os.Unsetenv("PASALO_EXE")
	if mal {
		avisar("Quedó instalado, pero no pude poner el ícono o el botón de la página.")
	}
	return exec.Command(d).Start() == nil
}

func copiar(de, a string) error {
	if err := os.MkdirAll(filepath.Dir(a), 0o755); err != nil {
		return err
	}
	o, err := os.Open(de)
	if err != nil {
		return err
	}
	defer o.Close()
	tmp := a + ".nuevo"
	n, err := os.Create(tmp)
	if err != nil {
		return err
	}
	_, err = io.Copy(n, o)
	if e := n.Close(); err == nil {
		err = e
	}
	if err == nil {
		err = os.Rename(tmp, a)
	}
	return err
}

func desinstalar() {
	callado("reg", "delete", claveReg, "/f")
	callado("powershell", "-NoProfile", "-Command", `Remove-Item -LiteralPath ([IO.Path]::Combine([Environment]::GetFolderPath('Desktop'),'Pasalo.lnk')) -ErrorAction SilentlyContinue`)
	avisar("Listo, quité el ícono y el botón de la página. Tus archivos siguen en su carpeta.")
}
