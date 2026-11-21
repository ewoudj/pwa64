// Ported from Emulator/Utilities/RingBuffer.h and speed-optimized for JS (mithrendal)
class RingBuffer {
  capacity: number;
  capacity_usable: number;
  r: number;
  w: number;
  elements: any;

  constructor(capacity: number) {
    this.capacity = capacity + 1;
    this.capacity_usable = capacity;
    this.r = 0;
    this.w = 0;
    this.elements = new ArrayBuffer(this.capacity);
  }

  clear(): void {
    this.r = 0;
    this.w = 0;
    for (let i = 0; i < this.capacity; i++) {
      this.elements[i] = null;
    }
  }

  align(offset: number): void {
    this.w = (this.r + offset) % this.capacity;
  }

  count(): number {
    return (this.capacity + this.w - this.r) % this.capacity;
  }
  free(): number {
    return this.capacity - this.count() - 1;
  }
  fillLevel(): number {
    return this.count() / this.capacity;
  }
  isEmpty(): boolean {
    return this.r == this.w;
  }
  isFull(): boolean {
    return this.count() == this.capacity - 1;
  }

  begin(): number {
    return this.r;
  }
  end(): number {
    return this.w;
  }
  next(i: number): number {
    return i < this.capacity - 1 ? i + 1 : 0;
  }
  prev(i: number): number {
    return i > 0 ? i - 1 : this.capacity - 1;
  }

  read(): any {
    const oldr = this.r;
    this.r = this.r < this.capacity_usable ? this.r + 1 : 0;
    return this.elements[oldr];
  }

  write(element: any): void {
    this.elements[this.w] = element;
    this.w = this.w < this.capacity_usable ? this.w + 1 : 0;
  }

  /** Original host had two `skip` overloads; the arity-1 form is the survivor. */
  skip(n: number = 1): void {
    this.r = (this.r + n) % this.capacity;
  }

  current(offset: number): any {
    return this.elements[(this.r + offset) % this.capacity];
  }
}
