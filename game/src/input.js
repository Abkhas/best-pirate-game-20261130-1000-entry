// SALTCHART — input.js. Keyboard + mouse.
// One job: turn keys and clicks into intents the game loop reads.
//   A / D or Left / Right — helm port / starboard
//   W / S — sail trim up / down (full <-> half <-> reefed)
//   Q — port broadside, E — starboard broadside
//   J — jettison one crate
//   Esc / P — pause, M — mute, Enter — start / continue
// Mouse: menus and the loadout (DOM buttons own their clicks; this file
// only tracks the pointer for the arc-side hint).

export class Input {
  constructor() {
    this.keys = new Set();
    this.pressed = new Set(); // edge-triggered, consumed by the loop
    this.pointer = { x: 0, y: 0, down: false };
    this._onKeyDown = (e) => {
      if (['ArrowLeft', 'ArrowRight', 'ArrowUp', 'ArrowDown', ' '].includes(e.key)) e.preventDefault();
      if (!this.keys.has(e.code)) this.pressed.add(e.code);
      this.keys.add(e.code);
    };
    this._onKeyUp = (e) => this.keys.delete(e.code);
    this._onBlur = () => { this.keys.clear(); };
    this._onMouse = (e) => { this.pointer.x = e.clientX; this.pointer.y = e.clientY; };
    this._onMouseDown = (e) => { this.pointer.down = true; this.pointer.x = e.clientX; this.pointer.y = e.clientY; };
    this._onMouseUp = () => { this.pointer.down = false; };
    window.addEventListener('keydown', this._onKeyDown);
    window.addEventListener('keyup', this._onKeyUp);
    window.addEventListener('blur', this._onBlur);
    window.addEventListener('mousemove', this._onMouse);
    window.addEventListener('mousedown', this._onMouseDown);
    window.addEventListener('mouseup', this._onMouseUp);
  }

  down(code) { return this.keys.has(code); }

  /** True once for the frame the key went down (edge). */
  hit(code) { return this.pressed.has(code); }

  /** Helm: -1 port, +1 starboard, 0 none. */
  helm() {
    const l = this.down('KeyA') || this.down('ArrowLeft') ? 1 : 0;
    const r = this.down('KeyD') || this.down('ArrowRight') ? 1 : 0;
    return r - l; // D = starboard turn = +1 (heading increases clockwise)
  }

  /** Called at the end of each frame: clear the edge set. */
  endFrame() { this.pressed.clear(); }
}
