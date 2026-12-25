// A growing list of numbers in a typed array, for building geometry: a plain JS array of millions of numbers takes 2-4
// times the room, plus every smaller copy it outgrew, and an old phone dies at that peak while loading.
export class NumList {
  constructor(Type = Float32Array) { this.a = new Type(64); this.length = 0; }
  push(...values) {
    if (this.length + values.length > this.a.length) {
      const grown = new this.a.constructor(Math.max(this.a.length * 2, this.length + values.length));
      grown.set(this.a);
      this.a = grown;
    }
    for (let i = 0; i < values.length; i++) this.a[this.length++] = values[i];
  }
  /** The numbers, cut to size (the list is emptied) */
  take() {
    const out = this.a.slice(0, this.length);
    this.a = new this.a.constructor(0); this.length = 0;
    return out;
  }
}
/** A triangle list from a NumList(Uint32Array) as a three.js index array: 16-bit where the vertex count allows */
export const indexArray = (list, vertices) => { const a = list.take(); return vertices <= 65535 ? new Uint16Array(a) : a; };
