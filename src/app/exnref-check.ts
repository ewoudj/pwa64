try {
  function supportsExnref(): boolean {
    const wasmBytes = new Uint8Array([
      0x00, 0x61, 0x73, 0x6d, 0x01, 0x00, 0x00, 0x00, 0x01, 0x05, 0x01, 0x60, 0x01, 0x69, 0x00,
    ]);
    return WebAssembly.validate(wasmBytes);
  }
  if (!supportsExnref()) {
    console.error("browser does not support exnref WebAssembly feature");
    alert(
      "This browser does not support a required WebAssembly feature (exnref). Please use a current Chrome, Edge, Firefox, or Safari.",
    );
  }
} catch (_e: unknown) {
  // ignore — older browsers without WebAssembly.validate
}
