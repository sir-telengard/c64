'use strict';

// Pin the player and core together; do not silently change the save-state format.
const emulatorData = 'https://cdn.emulatorjs.org/4.2.3/data/';
const status = document.getElementById('status');
window.EJS_player = '#game';
window.EJS_core = 'vice_x64sc';
window.EJS_pathtodata = emulatorData;
window.EJS_gameUrl = 'Telengard_1983_Avalon_Hill.d64';
window.EJS_gameName = 'Telengard-C64';
window.EJS_color = '#7062b9';
window.EJS_backgroundColor = '#40318d';
window.EJS_startButtonName = 'Enter Telengard';
window.EJS_startOnLoaded = false;
window.EJS_defaultOptions = {
  keyboardInput: 'enabled',
  lockMouse: 'disabled',
  vice_autoloadwarp: 'mute'
};
window.EJS_Buttons = { saveState: true, loadState: true, quickSave: false, quickLoad: false };
window.EJS_ready = () => {
  status.textContent = 'Ready. Click Enter Telengard to boot the disk.';
};
window.EJS_onGameStart = () => {
  status.textContent = 'C64 running. Allow the disk to load, then click the game screen and use your keyboard.';
};
const loader = document.createElement('script');
loader.src = emulatorData + 'loader.js';
loader.onerror = () => {
  status.textContent = 'The emulator could not be downloaded. Check your connection, allow cdn.emulatorjs.org, and reload to try again.';
};
document.body.appendChild(loader);
