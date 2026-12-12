// Pásalo: programa de conexión directa (Windows y Mac).
// Recibe archivos del cel por Wi-Fi local, sin internet. Un solo ejecutable, sin dependencias.
package main

import (
	"crypto/rand"
	"crypto/subtle"
	"embed"
	"encoding/hex"
	"encoding/json"
	"errors"
	"fmt"
	"io"
	"io/fs"
	"net"
	"net/http"
	"net/url"
	"os"
	"path/filepath"
	"regexp"
	"strconv"
	"strings"
	"sync"
	"sync/atomic"
	"time"
)

const version = "3.1"
const reserva = 500 << 20 // nunca llenar el disco por completo
const ocioso = 30 * time.Minute

//go:embed all:web
var webEmbebida embed.FS

type subida struct {
	cortar func()
	fin    chan struct{}
}
type tanda struct {
	ID     string `json:"id"`
	Listos int    `json:"listos"`
	Total  int    `json:"total"`
	Fallas int    `json:"fallas"`
	Van    int64  `json:"van"`
	Peso   int64  `json:"peso"`
	visto  time.Time
}
type recibido struct {
	Nombre string `json:"nombre"`
	Tam    int64  `json:"tam"`
}

var (
	carpeta, paraCel, parciales, clave string
	puerto                             int

	mu        sync.Mutex
	activos   = map[string]*subida{}
	hechos    = map[string]string{}
	ultimos   = []recibido{}
	tandaHoy  tanda
	bytesTot  atomic.Int64
	ultimoUso atomic.Int64
	idBien    = regexp.MustCompile(`^[a-z0-9]{16,64}$`)
	raros     = regexp.MustCompile(`[\\/:*?"<>|\x00-\x1f]`)
	reservado = regexp.MustCompile(`(?i)^(con|prn|aux|nul|com\d|lpt\d)(\.|$)`)
)

func main() {
	probar := os.Getenv("PASALO_PRUEBA") // carpeta de pruebas: no instala ni abre el navegador
	for _, a := range os.Args[1:] {
		if a == "quitar" {
			desinstalar()
			return
		}
	}
	// Si ya está abierto, solo se muestra la ventana
	for p := 8405; p <= 8410 && probar == ""; p++ {
		v := abierta(p)
		if v != "" && v != version { // quedó prendida otra versión: se releva
			r, _ := http.NewRequest("POST", fmt.Sprintf("http://localhost:%d/cerrar", p), nil)
			r.Header.Set("X-Pasalo", "1")
			if x, e := http.DefaultClient.Do(r); e == nil {
				x.Body.Close()
				time.Sleep(1200 * time.Millisecond)
				v = abierta(p)
			}
		}
		if v != "" {
			abrir(fmt.Sprintf("http://localhost:%d/", p))
			return
		}
	}
	if probar == "" && preparar() {
		return // otra copia ya instalada tomó el lugar
	}
	if err := carpetas(probar); err != nil {
		avisar("No pude crear la carpeta para guardar los archivos: " + err.Error())
		return
	}
	var oyente net.Listener
	var err error
	for puerto = 8405; puerto <= 8410; puerto++ {
		en := ""
		if probar != "" {
			puerto, en = 8499, "127.0.0.1" // en pruebas no sale a la red
		}
		// En Windows otro programa puede tener el puerto solo en IPv4: se revisa antes
		if c, e := net.DialTimeout("tcp4", fmt.Sprintf("127.0.0.1:%d", puerto), 300*time.Millisecond); e == nil {
			c.Close()
			err = errors.New("ocupado")
			continue
		}
		if oyente, err = net.Listen("tcp", fmt.Sprintf("%s:%d", en, puerto)); err == nil {
			break
		}
	}
	if oyente == nil {
		avisar("No pude encender la conexión directa. Reinicia la compu e intenta otra vez.")
		return
	}
	usar()
	if probar == "" {
		abrir(fmt.Sprintf("http://localhost:%d/", puerto))
		go vigilar()
	}
	s := &http.Server{Handler: http.HandlerFunc(atender), ReadHeaderTimeout: 15 * time.Second, IdleTimeout: 2 * time.Minute}
	s.Serve(oyente)
}

func usar() { ultimoUso.Store(time.Now().Unix()) }

// Se apaga solo si nadie lo usa
func vigilar() {
	for range time.Tick(time.Minute) {
		mu.Lock()
		n := len(activos)
		mu.Unlock()
		if n == 0 && time.Since(time.Unix(ultimoUso.Load(), 0)) > ocioso {
			os.Exit(0)
		}
	}
}

// Versión de Pásalo que atiende en ese puerto, o vacío
func abierta(p int) string {
	c := http.Client{Timeout: 500 * time.Millisecond}
	r, err := c.Get(fmt.Sprintf("http://localhost:%d/pasalo", p))
	if err != nil {
		return ""
	}
	defer r.Body.Close()
	b, _ := io.ReadAll(io.LimitReader(r.Body, 64))
	v, ok := strings.CutPrefix(string(b), "pasalo ")
	if r.StatusCode != 200 || !ok {
		return ""
	}
	return v
}

func carpetas(probar string) error {
	casa, err := os.UserHomeDir()
	if err != nil {
		return err
	}
	conf, err := os.UserConfigDir()
	if err != nil {
		return err
	}
	conf = filepath.Join(conf, "Pasalo")
	carpeta = filepath.Join(casa, "Downloads", "CARGAS")
	if suya := filepath.Join(casa, "PROYECTOS", "CARGAS"); esCarpeta(suya) {
		carpeta = suya // la que ya usa Crhis en su PC
	}
	if probar != "" {
		carpeta, conf = filepath.Join(probar, "CARGAS"), filepath.Join(probar, "conf")
	}
	paraCel, parciales = filepath.Join(carpeta, "PARA EL CEL"), filepath.Join(carpeta, ".a-medias")
	for _, d := range []string{paraCel, parciales, conf} {
		if err := os.MkdirAll(d, 0o755); err != nil {
			return err
		}
	}
	// Clave fija de esta compu: sin ella nadie más del Wi-Fi puede entrar
	arch := filepath.Join(conf, "clave.txt")
	b, _ := os.ReadFile(arch)
	clave = strings.TrimSpace(string(b))
	if len(clave) < 24 {
		r := make([]byte, 12)
		if _, err := rand.Read(r); err != nil {
			return err
		}
		clave = hex.EncodeToString(r)
		return os.WriteFile(arch, []byte(clave), 0o600)
	}
	return nil
}

func esCarpeta(d string) bool { i, e := os.Stat(d); return e == nil && i.IsDir() }
func pesa(f string) int64 {
	if i, e := os.Stat(f); e == nil {
		return i.Size()
	}
	return 0
}

func responder(w http.ResponseWriter, c int, o any) {
	w.Header().Set("Content-Type", "application/json")
	w.Header().Set("Cache-Control", "no-store")
	w.WriteHeader(c)
	json.NewEncoder(w).Encode(o)
}

type m = map[string]any

func atender(w http.ResponseWriter, r *http.Request) {
	q, ruta := r.URL.Query(), r.URL.Path
	ip, _, _ := net.SplitHostPort(r.RemoteAddr)
	host := r.Host
	if h, _, e := net.SplitHostPort(host); e == nil {
		host = h
	}
	// Lo de la compu (QR, carpeta, cerrar) solo se atiende desde esta misma compu
	esPC := net.ParseIP(ip).IsLoopback() && (host == "localhost" || host == "127.0.0.1")
	w.Header().Set("Referrer-Policy", "no-referrer")
	w.Header().Set("X-Content-Type-Options", "nosniff")
	if r.Method == "GET" {
		switch {
		case ruta == "/pasalo":
			fmt.Fprint(w, "pasalo "+version)
			return
		case ruta == "/":
			p := "cel.html"
			if esPC && !q.Has("cel") {
				p = "inicio.html"
			}
			w.Header().Set("X-Frame-Options", "DENY")
			archivo(w, r, p)
			return
		case ruta == "/directo" && esPC:
			w.Header().Set("X-Frame-Options", "SAMEORIGIN")
			archivo(w, r, "pc.html")
			return
		case strings.HasPrefix(ruta, "/internet/") && esPC:
			// La misma app de la página web; lo que comparte con el modo directo no se guarda dos veces
			n := strings.TrimPrefix(ruta, "/internet/")
			if n == "" {
				n = "index.html"
			}
			w.Header().Set("X-Frame-Options", "SAMEORIGIN")
			if _, e := fs.Stat(webEmbebida, "web/internet/"+n); e == nil {
				n = "internet/" + n
			}
			archivo(w, r, n)
			return
		case ruta == "/pc" && esPC:
			usar()
			estadoPC(w)
			return
		case !strings.HasSuffix(ruta, ".html") && !strings.HasPrefix(ruta, "/internet"):
			if i, e := fs.Stat(webEmbebida, "web"+ruta); e == nil && !i.IsDir() {
				archivo(w, r, ruta[1:])
				return
			}
		}
	}
	// El encabezado propio impide que otra página web dispare estas órdenes
	if r.Method == "POST" && esPC && r.Header.Get("X-Pasalo") == "1" {
		switch ruta {
		case "/carpeta":
			abrir(carpeta)
			responder(w, 200, m{"listo": true})
			return
		case "/cerrar":
			responder(w, 200, m{"listo": true})
			go func() { time.Sleep(300 * time.Millisecond); os.Exit(0) }()
			return
		}
	}
	k := r.Header.Get("X-Clave")
	if k == "" {
		k = q.Get("k")
	}
	if subtle.ConstantTimeCompare([]byte(k), []byte(clave)) != 1 {
		responder(w, 403, m{"error": "clave"})
		return
	}
	usar()
	id := q.Get("id")
	if (ruta == "/estado" || ruta == "/subir" || ruta == "/cancelar" || ruta == "/tanda") && !idBien.MatchString(id) {
		responder(w, 400, m{"error": "datos"})
		return
	}
	switch r.Method + ruta {
	case "GET/estado": // ¿cuánto tengo ya de este archivo, y cabe lo que falta?
		cortar(id)
		tengo := pesa(filepath.Join(parciales, id))
		total, _ := strconv.ParseInt(q.Get("tam"), 10, 64)
		responder(w, 200, m{"listo": yaEsta(id), "tengo": tengo, "cabe": cabe(total - tengo)})
	case "POST/cancelar":
		cortar(id)
		os.Remove(filepath.Join(parciales, id))
		responder(w, 200, m{"listo": true})
	case "POST/subir":
		subir(w, r, id, q)
	case "POST/tanda":
		n := func(c string) int64 { v, _ := strconv.ParseInt(q.Get(c), 10, 64); return max(0, v) }
		mu.Lock()
		tandaHoy = tanda{id, int(n("listos")), int(n("total")), int(n("fallas")), n("van"), n("peso"), time.Now()}
		mu.Unlock()
		responder(w, 200, m{"listo": true})
	case "GET/lista":
		lista := []recibido{}
		es, _ := os.ReadDir(paraCel)
		for _, e := range es {
			if i, err := e.Info(); err == nil && i.Mode().IsRegular() && !strings.HasPrefix(e.Name(), ".") && !strings.EqualFold(e.Name(), "desktop.ini") && !strings.EqualFold(e.Name(), "thumbs.db") {
				lista = append(lista, recibido{e.Name(), i.Size()})
			}
		}
		responder(w, 200, lista)
	case "GET/bajar":
		n := q.Get("n")
		f := filepath.Join(paraCel, n)
		i, err := os.Lstat(f)
		if n != filepath.Base(n) || strings.ContainsAny(n, `/\`) || err != nil || !i.Mode().IsRegular() {
			responder(w, 404, m{"error": "no está"})
			return
		}
		w.Header().Set("Content-Type", "application/octet-stream")
		w.Header().Set("Content-Disposition", "attachment; filename*=UTF-8''"+url.PathEscape(n))
		http.ServeFile(w, r, f)
	default:
		responder(w, 404, m{"error": "no existe"})
	}
}

func archivo(w http.ResponseWriter, r *http.Request, n string) {
	tipos := map[string]string{".html": "text/html; charset=utf-8", ".js": "text/javascript; charset=utf-8", ".css": "text/css; charset=utf-8", ".png": "image/png", ".webp": "image/webp", ".wav": "audio/wav"}
	w.Header().Set("Content-Type", tipos[filepath.Ext(n)])
	w.Header().Set("Cache-Control", "no-cache")
	f, err := webEmbebida.Open("web/" + n)
	if err != nil {
		http.NotFound(w, r)
		return
	}
	defer f.Close()
	s, ok := f.(io.ReadSeeker) // una carpeta no se puede leer
	if !ok {
		http.NotFound(w, r)
		return
	}
	http.ServeContent(w, r, n, time.Time{}, s) // responde por partes: Safari lo pide así para el audio
}

func estadoPC(w http.ResponseWriter) {
	ips := []string{}
	// La salida normal a la red va primero
	if c, e := net.Dial("udp4", "192.0.2.1:9"); e == nil {
		ips = append(ips, c.LocalAddr().(*net.UDPAddr).IP.String())
		c.Close()
	}
	as, _ := net.InterfaceAddrs()
	for _, a := range as {
		if n, ok := a.(*net.IPNet); ok && n.IP.To4() != nil && n.IP.IsPrivate() && (len(ips) == 0 || ips[0] != n.IP.String()) {
			ips = append(ips, n.IP.String())
		}
	}
	mu.Lock()
	defer mu.Unlock()
	responder(w, 200, m{"ips": ips, "puerto": puerto, "clave": clave, "carpeta": carpeta, "libre": libre(carpeta), "bytes": bytesTot.Load(),
		"activos": len(activos), "ultimos": ultimos, "tanda": tandaHoy, "calla": int(time.Since(tandaHoy.visto).Seconds()), "version": version})
}

func cabe(falta int64) bool { l := libre(carpeta); return l < 0 || l-falta > reserva }

// Si el usuario ya movió o borró el archivo, se acepta otra vez
func yaEsta(id string) bool {
	mu.Lock()
	n, ok := hechos[id]
	mu.Unlock()
	if !ok {
		return false
	}
	_, err := os.Stat(filepath.Join(carpeta, n))
	return err == nil
}

func cortar(id string) {
	mu.Lock()
	a := activos[id]
	mu.Unlock()
	if a != nil {
		a.cortar()
		<-a.fin
	}
}

func subir(w http.ResponseWriter, r *http.Request, id string, q url.Values) {
	total, e1 := strconv.ParseInt(q.Get("tam"), 10, 64)
	desde, e2 := strconv.ParseInt(q.Get("desde"), 10, 64)
	if e1 != nil || e2 != nil || total < 0 || desde < 0 || desde > total {
		responder(w, 400, m{"error": "datos"})
		return
	}
	if yaEsta(id) {
		responder(w, 200, m{"listo": true})
		return
	}
	a := &subida{cortar: func() { http.NewResponseController(w).SetReadDeadline(time.Unix(1, 0)) }, fin: make(chan struct{})}
	mu.Lock()
	if activos[id] != nil {
		mu.Unlock()
		responder(w, 409, m{"error": "ocupado"})
		return
	}
	activos[id] = a
	mu.Unlock()
	defer func() { mu.Lock(); delete(activos, id); mu.Unlock(); close(a.fin) }()

	parcial := filepath.Join(parciales, id)
	if t := pesa(parcial); t != desde {
		responder(w, 409, m{"error": "posicion", "tengo": t})
		return
	}
	if !cabe(total - desde) {
		responder(w, 507, m{"error": "espacio"})
		return
	}
	f, err := os.OpenFile(parcial, os.O_CREATE|os.O_WRONLY|os.O_APPEND, 0o644)
	if err != nil {
		responder(w, 500, m{"error": "guardar"})
		return
	}
	n, err := io.CopyBuffer(struct{ io.Writer }{f}, struct{ io.Reader }{&contador{http.MaxBytesReader(w, r.Body, total-desde)}}, make([]byte, 1<<20))
	if e := f.Close(); err == nil {
		err = e
	}
	if desde+n != total {
		var disco *os.PathError
		if errors.As(err, &disco) {
			responder(w, 500, m{"error": "guardar"})
			return
		}
		responder(w, 409, m{"error": "posicion", "tengo": desde + n})
		return
	}
	if err != nil {
		responder(w, 500, m{"error": "guardar"})
		return
	}
	nombre, err := acomodar(parcial, limpio(q.Get("nombre")))
	if err != nil {
		responder(w, 500, m{"error": "guardar"})
		return
	}
	mu.Lock()
	hechos[id] = nombre
	ultimos = append([]recibido{{nombre, total}}, ultimos...)
	if len(ultimos) > 300 {
		ultimos = ultimos[:300]
	}
	mu.Unlock()
	responder(w, 200, m{"listo": true, "nombre": nombre})
}

type contador struct{ io.Reader }

func (c *contador) Read(p []byte) (int, error) {
	n, e := c.Reader.Read(p)
	bytesTot.Add(int64(n))
	return n, e
}

func limpio(n string) string {
	n = raros.ReplaceAllString(filepath.Base(strings.ReplaceAll(n, `\`, "/")), "_")
	if r := []rune(n); len(r) > 150 {
		n = string(r[len(r)-150:])
	}
	n = strings.TrimLeft(strings.TrimRight(n, ". "), ".")
	if n == "" || reservado.MatchString(n) {
		n = "_" + n
	}
	return n
}

// Pasa el archivo terminado a su lugar sin encimar ninguno que ya exista
func acomodar(parcial, nombre string) (string, error) {
	ext := filepath.Ext(nombre)
	base := strings.TrimSuffix(nombre, ext)
	for i := 0; ; i++ {
		n := nombre
		if i > 0 {
			n = fmt.Sprintf("%s (%d)%s", base, i, ext)
		}
		f, err := os.OpenFile(filepath.Join(carpeta, n), os.O_CREATE|os.O_EXCL|os.O_WRONLY, 0o644)
		if errors.Is(err, fs.ErrExist) {
			continue
		}
		if err != nil {
			return "", err
		}
		f.Close()
		if err = os.Rename(parcial, filepath.Join(carpeta, n)); err != nil {
			os.Remove(filepath.Join(carpeta, n))
		}
		return n, err
	}
}
