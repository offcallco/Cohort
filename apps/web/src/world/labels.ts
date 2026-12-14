import * as THREE from "three";

// A text sprite that always faces the camera: name tags, building banners, speech bubbles.
export class Label {
  readonly sprite: THREE.Sprite;
  private readonly canvas = document.createElement("canvas");
  private readonly tex: THREE.CanvasTexture;
  private text = "";

  constructor(private readonly heightInBlocks = 0.32) {
    this.tex = new THREE.CanvasTexture(this.canvas);
    this.tex.colorSpace = THREE.SRGBColorSpace;
    this.tex.minFilter = THREE.LinearFilter;
    this.sprite = new THREE.Sprite(new THREE.SpriteMaterial({ map: this.tex, depthTest: true, transparent: true }));
  }

  // Lines of text; the first is drawn in `accent` when given.
  set(lines: string[], options: { accent?: string; background?: string } = {}) {
    const text = `${lines.join("\n")}|${options.accent ?? ""}|${options.background ?? ""}`;
    if (text === this.text) return;
    this.text = text;
    const scale = 2;
    const fontSize = 22 * scale;
    const pad = 10 * scale;
    const ctx = this.canvas.getContext("2d")!;
    ctx.font = `${fontSize}px "Pixelify Sans", monospace`;
    const width = Math.max(...lines.map((l) => ctx.measureText(l).width)) + pad * 2;
    const lineHeight = fontSize * 1.2;
    const height = lines.length * lineHeight + pad * 1.2;
    this.canvas.width = Math.ceil(width);
    this.canvas.height = Math.ceil(height);
    ctx.font = `${fontSize}px "Pixelify Sans", monospace`;
    ctx.fillStyle = options.background ?? "rgba(0, 0, 0, 0.55)";
    ctx.fillRect(0, 0, this.canvas.width, this.canvas.height);
    ctx.textBaseline = "top";
    lines.forEach((line, i) => {
      ctx.fillStyle = i === 0 && options.accent ? options.accent : "#ffffff";
      ctx.fillText(line, pad, pad * 0.6 + i * lineHeight);
    });
    this.tex.needsUpdate = true;
    const h = this.heightInBlocks * lines.length;
    this.sprite.scale.set((h * this.canvas.width) / this.canvas.height, h, 1);
  }

  dispose() {
    this.tex.dispose();
    this.sprite.material.dispose();
  }
}
