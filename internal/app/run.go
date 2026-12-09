package app

import (
	"os"
	"path/filepath"
	"sync"

	"github.com/egoist/mygo"
	// MyGo's own labels, of its menu items and dialogs, in Chinese: the app
	// translates its own text, and SetLanguages makes these two the languages
	// it comes in.
	_ "github.com/egoist/mygo/locales/zh-Hans"
)

// Command is sent to the page when a menu item asks it to act, e.g.
// "open", "commit" or "fetch".
var Command = mygo.NewEvent[string]("app:command")

// saveGate decides whether a close or a quit may proceed: the page reports
// its unsaved count, and a close with edits is deferred until the page has
// written them. The page then calls CloseWindow or QuitApp, which open the
// gate for the retried close. The allowance belongs to that one attempt: a
// canceled quit clears it, and so does the next window, because the process
// outlives its window on macOS.
var saveGate struct {
	mu         sync.Mutex
	unsaved    int
	allowClose bool
	allowQuit  bool
}

// cancelSaveGate closes the gate again after a quit that did not happen, as
// OnQuitCanceled reports: the page's allowance to close was for the quit it
// had just saved for, and the app goes on running with edits of its own to
// ask about.
func cancelSaveGate() {
	saveGate.mu.Lock()
	saveGate.allowQuit = false
	saveGate.allowClose = false
	saveGate.mu.Unlock()
}

// Run starts GitJet with its services and window.
func Run() error {
	app := mygo.App
	app.SetName("GitJet")
	// The languages the app comes in: its pages and menu labels say them
	// themselves, and this makes MyGo's own labels, its dialogs and its
	// standard menu items, say them too.
	app.SetLanguages("en", "zh-Hans")
	c := newCore()
	if len(os.Args) > 1 {
		if st, err := os.Stat(os.Args[1]); err == nil && st.IsDir() {
			c.startup = os.Args[1]
			// A window opened on another repository keeps its own geometry,
			// so it does not land exactly on the window that opened it.
			secondary = true
		}
	}
	mygo.Bind(&Workspace{c: c})
	mygo.Bind(&Git{c: c})

	// Files and folders the system opens reach the app here: a repository
	// given on the command line is the startup one and opens in Bootstrap,
	// and any other, from Open Recent, the Dock menu and Finder, opens in
	// the window the page already has.
	app.OnOpenFile(func(path string) {
		c.mu.Lock()
		startup := c.startup
		c.mu.Unlock()
		if startup != "" && samePath(startup, path) {
			return
		}
		path = repositoryPath(path)
		if path == "" {
			return
		}
		app.WhenReady(func() {
			if window() == nil {
				c.mu.Lock()
				c.startup = path
				c.mu.Unlock()
				openWindow()
				return
			}
			Command.Broadcast("open:" + path)
		})
	})

	// IDEA saves every document on exit; GitJet asks the page to do that
	// before the window or the app goes away. A quit whose save fails stays
	// canceled, so a failed write cannot lose the edits.
	app.OnBeforeQuit(func(e *mygo.QuitEvent) {
		saveGate.mu.Lock()
		unsaved, allow := saveGate.unsaved, saveGate.allowQuit
		saveGate.mu.Unlock()
		if allow || unsaved == 0 {
			return
		}
		e.PreventDefault()
		Command.Broadcast("save-and-quit")
	})
	// A quit the page did not bring about ends as a canceled one, whether the
	// gate or something else stopped it. Without this the allowance QuitApp
	// gave would outlive the attempt, and a later quit would skip the save.
	app.OnQuitCanceled(cancelSaveGate)
	app.WhenReady(func() {
		applyMenu(c.languageSetting())
		openWindow()
	})
	app.OnWindowAllClosed(func() { setWindow(nil) })
	app.OnActivate(func(hasVisibleWindows bool) {
		if !hasVisibleWindows {
			openWindow()
		}
	})
	return app.Run()
}

// windowRef is the window this process shows, nil while it has none.
var (
	windowMu  sync.Mutex
	windowRef *mygo.Window
)

func window() *mygo.Window {
	windowMu.Lock()
	defer windowMu.Unlock()
	return windowRef
}

func setWindow(w *mygo.Window) {
	windowMu.Lock()
	windowRef = w
	windowMu.Unlock()
}

// repositoryPath is the folder to open for a path the system opened: a
// repository may be dragged in as any file of it.
func repositoryPath(path string) string {
	st, err := os.Stat(path)
	if err != nil {
		return ""
	}
	if st.IsDir() {
		return path
	}
	return filepath.Dir(path)
}

// samePath tells whether two paths name the same place, as the startup
// repository and the one the system reports for it do.
func samePath(a, b string) bool {
	aa, err := filepath.Abs(a)
	if err != nil {
		return a == b
	}
	bb, err := filepath.Abs(b)
	if err != nil {
		return a == b
	}
	return aa == bb
}

// secondary is true when this process was started on a repository given on
// the command line, which makes it an extra window of the app.
var secondary bool

func openWindow() {
	stateKey := "main"
	if secondary {
		stateKey = "main-2"
	}
	// A fresh window has not been saved for yet, whatever the page had
	// allowed the one before it to do. A quit in progress keeps its own
	// allowance: it closes every window.
	saveGate.mu.Lock()
	if !saveGate.allowQuit {
		saveGate.allowClose = false
	}
	saveGate.mu.Unlock()
	w := mygo.NewWindow(mygo.WindowOptions{
		Title:                mygo.App.Name(),
		Width:                1440,
		Height:               900,
		MinWidth:             900,
		MinHeight:            560,
		TitleBarStyle:        mygo.TitleBarHidden,
		TitleBarHeight:       52,
		TrafficLightPosition: &mygo.Point{X: 20, Y: 19},
		BackgroundColor:      "light-dark(#f5f5f7, #141416)",
		StateKey:             stateKey,
		URL:                  "/",
	})
	setWindow(w)
	// Closing the window is IDEA's other exit: write the edited tabs first,
	// then close for real. A failed write leaves the window open with the
	// error the page showed.
	w.OnClose(func(e *mygo.CloseEvent) {
		saveGate.mu.Lock()
		unsaved, allow := saveGate.unsaved, saveGate.allowClose
		saveGate.mu.Unlock()
		if allow || unsaved == 0 {
			return
		}
		e.PreventDefault()
		Command.Broadcast("save-and-close")
	})
	w.OnClosed(func() { setWindow(nil) })
	installPageContextMenu(w)
}

// applyMenu installs the menu for the language setting, replacing whatever
// menu is showing, and makes MyGo's own labels say the same language.
func applyMenu(setting string) {
	// "system" leaves MyGo to the user's languages, as the app does then.
	// MyGo's strings are Simplified Chinese; the app has no Traditional one.
	locale := ""
	switch setting {
	case string(langZH):
		locale = "zh-Hans"
	case string(langEN):
		locale = "en"
	}
	mygo.App.SetLocale(locale)
	mygo.App.SetMenu(buildMenu(resolveLang(setting)))
}

func buildMenu(l lang) *mygo.Menu {
	send := func(cmd string) func(*mygo.MenuItem, *mygo.Window) {
		return func(*mygo.MenuItem, *mygo.Window) { Command.Broadcast(cmd) }
	}
	view := []*mygo.MenuItem{
		{Label: l.tr("menu.commitTab"), Accelerator: "CmdOrCtrl+9", Click: send("tab:commit")},
		{Label: l.tr("menu.logTab"), Accelerator: "CmdOrCtrl+0", Click: send("tab:branch")},
		{Label: l.tr("menu.filesTab"), Accelerator: "CmdOrCtrl+Shift+E", Click: send("tab:files")},
		{Label: l.tr("menu.consoleTab"), Accelerator: "CmdOrCtrl+Shift+9", Click: send("tab:console")},
		mygo.Separator(),
		{Label: l.tr("menu.refresh"), Accelerator: "CmdOrCtrl+R", Click: send("refresh")},
	}
	if mygo.IsDev() {
		// A dev page outlives Go rebuilds; these recover a stale page or a
		// chunk the dev server replaced without asking the page to reload.
		view = append(view, mygo.Separator(),
			&mygo.MenuItem{Label: "Developer Tools", Accelerator: "Alt+CmdOrCtrl+I", Role: mygo.RoleToggleDevTools},
			&mygo.MenuItem{Label: "Reload", Accelerator: "CmdOrCtrl+Shift+R", Click: send("reload")},
		)
	}
	view = append(view, mygo.Separator(), &mygo.MenuItem{Role: mygo.RoleToggleFullScreen})
	return mygo.NewMenu([]*mygo.MenuItem{
		{Role: mygo.RoleAppMenu},
		{Label: l.tr("menu.file"), Submenu: []*mygo.MenuItem{
			{Label: l.tr("menu.openRepo"), Accelerator: "CmdOrCtrl+O", Click: send("open")},
			{Label: l.tr("menu.clone"), Click: send("clone")},
			{Label: l.tr("menu.init"), Click: send("init")},
			// The repositories the app opened lately, as the system lists
			// them in the Dock menu and the jump list; choosing one comes
			// back through App.OnOpenFile.
			{Role: mygo.RoleOpenRecent},
			{Label: l.tr("menu.quickOpen"), Accelerator: "CmdOrCtrl+P", Click: send("quickopen")},
			// IDEA's Save All: every unsaved tab, one refresh.
			{Label: l.tr("menu.saveAll"), Accelerator: "CmdOrCtrl+S", Click: send("save")},
			{Label: l.tr("menu.closeTab"), Accelerator: "CmdOrCtrl+W", Click: send("closetab")},
			{Label: l.tr("menu.closeRepo"), Accelerator: "CmdOrCtrl+Shift+W", Click: send("close")},
			mygo.Separator(),
			{Label: l.tr("menu.settings"), Accelerator: "CmdOrCtrl+,", Click: send("settings")},
			mygo.Separator(),
			{Role: mygo.RoleQuit},
		}},
		{Label: l.tr("menu.edit"), Submenu: []*mygo.MenuItem{
			{Role: mygo.RoleUndo}, {Role: mygo.RoleRedo}, mygo.Separator(),
			{Role: mygo.RoleCut}, {Role: mygo.RoleCopy}, {Role: mygo.RolePaste},
			{Role: mygo.RoleSelectAll},
		}},
		{Label: l.tr("menu.view"), Submenu: view},
		{Label: l.tr("menu.git"), Submenu: []*mygo.MenuItem{
			{Label: l.tr("menu.commit"), Accelerator: "CmdOrCtrl+K", Click: send("commit")},
			{Label: l.tr("menu.push"), Accelerator: "CmdOrCtrl+Shift+K", Click: send("push")},
			{Label: l.tr("menu.pull"), Accelerator: "CmdOrCtrl+T", Click: send("pull")},
			{Label: l.tr("menu.fetch"), Click: send("fetch")},
			{Label: l.tr("menu.branches"), Accelerator: "CmdOrCtrl+Shift+`", Click: send("branches")},
			{Label: l.tr("menu.merge"), Click: send("merge")},
			{Label: l.tr("menu.stash"), Accelerator: "CmdOrCtrl+Shift+S", Click: send("stash")},
			mygo.Separator(),
			{Label: l.tr("menu.repoTools"), Click: send("repo-tools")},
			{Label: l.tr("menu.remotes"), Click: send("remotes")},
			{Label: l.tr("menu.cleanupBranches"), Click: send("cleanup-branches")},
			{Label: l.tr("menu.resolveConflicts"), Click: send("resolve-conflicts")},
			{Label: l.tr("menu.browseRevision"), Click: send("browse-revision")},
			mygo.Separator(),
			{Label: l.tr("menu.showConsole"), Click: send("tab:console")},
		}},
		{Label: l.tr("menu.window"), Submenu: []*mygo.MenuItem{{Role: mygo.RoleMinimize}, {Role: mygo.RoleZoom}}},
	})
}
