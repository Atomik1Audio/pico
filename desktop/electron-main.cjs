// ATOMIK — Windows desktop shell (Electron) for the bundled web UI.
// Mirrors desktop/main.swift: fixed Figma stage proportions, no browser chrome.

const { app, BrowserWindow, Menu, shell, globalShortcut, session } = require("electron");
const path = require("path");
const fs = require("fs");

const STAGE = { width: 1440, height: 1024 };
const MIN = { width: 900, height: 640 };
const BG = "#222225";

let mainWindow = null;

// The DSPi's vendor interface (USB interface 2, WinUSB on Windows). The UI talks to it
// over WebUSB, so no DSPi Console hub is needed next to this app.
const DSPI = { vendorId: 0x2e8b, productId: 0xfeaa };
const isDspi = (d) => d && d.vendorId === DSPI.vendorId && d.productId === DSPI.productId;

function allowDspiUsb() {
  const ses = session.defaultSession;
  // Lets navigator.usb.getDevices() return the DSPi without a chooser, and lets the
  // page see plug / unplug events for it.
  // Other permissions keep Electron's default (allowed for the local UI).
  ses.setPermissionCheckHandler(() => true);
  ses.setDevicePermissionHandler((details) => details.deviceType === "usb" && isDspi(details.device));
  // navigator.usb.requestDevice(): pick the DSPi straight away.
  ses.on("select-usb-device", (event, details, callback) => {
    event.preventDefault();
    const dev = details.deviceList.find(isDspi);
    callback(dev ? dev.deviceId : undefined);
  });
}

function webRoot() {
  // Packaged: resources/web ; Dev/build: ../dist next to desktop/
  if (app.isPackaged) {
    return path.join(process.resourcesPath, "web");
  }
  return path.join(__dirname, "..", "dist");
}

function placeWindow(win) {
  const { screen } = require("electron");
  const display = screen.getPrimaryDisplay();
  const work = display.workArea;
  const margin = 8;
  const maxW = work.width - margin * 2;
  const maxH = work.height - margin * 2;
  const scale = Math.min(1, maxW / STAGE.width, maxH / STAGE.height);
  const width = Math.round(STAGE.width * scale);
  const height = Math.round(STAGE.height * scale);
  const x = Math.round(work.x + (work.width - width) / 2);
  const y = Math.round(work.y + (work.height - height) / 2);
  win.setBounds({ x, y, width, height });
}

function createWindow() {
  const root = webRoot();
  const indexHtml = path.join(root, "index.html");
  if (!fs.existsSync(indexHtml)) {
    console.error(`Missing UI build at ${indexHtml}. Run: npm run build`);
    app.quit();
    return;
  }

  mainWindow = new BrowserWindow({
    width: STAGE.width,
    height: STAGE.height,
    minWidth: MIN.width,
    minHeight: MIN.height,
    backgroundColor: BG,
    title: "ATOMIK",
    autoHideMenuBar: true,
    show: false,
    webPreferences: {
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: true,
    },
  });

  // Keep Figma aspect ratio while resizing (same idea as macOS contentAspectRatio).
  mainWindow.setAspectRatio(STAGE.width / STAGE.height);

  mainWindow.once("ready-to-show", () => {
    placeWindow(mainWindow);
    mainWindow.show();
  });

  mainWindow.webContents.setWindowOpenHandler(({ url }) => {
    shell.openExternal(url);
    return { action: "deny" };
  });

  mainWindow.loadFile(indexHtml);

  mainWindow.on("closed", () => {
    mainWindow = null;
  });
}

function buildMenu() {
  const isMac = process.platform === "darwin";
  const template = [
    ...(isMac
      ? [
          {
            label: app.name,
            submenu: [
              { role: "about" },
              { type: "separator" },
              {
                label: "Settings…",
                accelerator: "CmdOrCtrl+,",
                click: () =>
                  mainWindow?.webContents.sendInputEvent({
                    type: "keyDown",
                    keyCode: ",",
                    modifiers: ["control"],
                  }),
              },
              { type: "separator" },
              { role: "quit" },
            ],
          },
        ]
      : []),
    {
      label: "File",
      submenu: [
        {
          label: "Save to Preset",
          accelerator: "CmdOrCtrl+S",
          click: () => {
            mainWindow?.webContents.executeJavaScript(
              `window.dispatchEvent(new KeyboardEvent('keydown', {key: 's', ctrlKey: true, bubbles: true}))`,
            );
          },
        },
        { type: "separator" },
        isMac ? { role: "close" } : { role: "quit" },
      ],
    },
    {
      label: "Edit",
      submenu: [
        { role: "undo" },
        { role: "redo" },
        { type: "separator" },
        { role: "cut" },
        { role: "copy" },
        { role: "paste" },
        { role: "selectAll" },
      ],
    },
    {
      label: "View",
      submenu: [
        {
          label: "Reload Interface",
          accelerator: "CmdOrCtrl+Alt+R",
          click: () => mainWindow?.reload(),
        },
        { type: "separator" },
        {
          label: "Actual Size",
          accelerator: "CmdOrCtrl+0",
          click: () => {
            if (mainWindow) placeWindow(mainWindow);
          },
        },
        { type: "separator" },
        { role: "togglefullscreen" },
      ],
    },
    {
      label: "Window",
      submenu: [{ role: "minimize" }, { role: "zoom" }],
    },
  ];

  if (!isMac) {
    template.unshift({
      label: "ATOMIK",
      submenu: [
        {
          label: "Settings…",
          accelerator: "CmdOrCtrl+,",
          click: () => {
            mainWindow?.webContents.executeJavaScript(
              `window.dispatchEvent(new KeyboardEvent('keydown', {key: ',', ctrlKey: true, bubbles: true}))`,
            );
          },
        },
        { type: "separator" },
        { role: "quit" },
      ],
    });
  }

  Menu.setApplicationMenu(Menu.buildFromTemplate(template));
}

app.whenReady().then(() => {
  allowDspiUsb();
  buildMenu();
  createWindow();

  app.on("activate", () => {
    if (BrowserWindow.getAllWindows().length === 0) createWindow();
  });
});

app.on("window-all-closed", () => {
  globalShortcut.unregisterAll();
  if (process.platform !== "darwin") app.quit();
});
