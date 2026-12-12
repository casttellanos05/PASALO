package main

import (
	"os"
	"os/exec"
	"syscall"
)

func avisar(t string) {
	exec.Command("osascript", "-e", "on run a", "-e", `display alert "Pásalo" message (item 1 of a)`, "-e", "end run", t).Run()
}
func abrir(que string) { exec.Command("open", que).Start() }

func libre(d string) int64 {
	var s syscall.Statfs_t
	if syscall.Statfs(d, &s) != nil {
		return -1
	}
	return int64(s.Bavail) * int64(s.Bsize)
}

// En Mac el .app ya registra el botón «Abrir» de la página (Info.plist).
// El programa se separa en segundo plano para que el ícono se pueda volver a tocar siempre.
func preparar() bool {
	if os.Getenv("PASALO_FONDO") == "1" {
		return false
	}
	yo, err := os.Executable()
	if err != nil {
		return false
	}
	c := exec.Command(yo)
	c.Env = append(os.Environ(), "PASALO_FONDO=1")
	c.SysProcAttr = &syscall.SysProcAttr{Setsid: true}
	return c.Start() == nil
}

func desinstalar() { avisar("Para quitar Pásalo, arrastra el programa a la Papelera.") }
