declare module '@diffusionstudio/piper-wasm/build/piper_phonemize.js' {
    /** Emscripten factory for the Piper phonemizer (eSpeak NG). */
    const createPiperPhonemize: (options: Record<string, unknown>) => Promise<{ callMain: (args: string[]) => void }>;
    export default createPiperPhonemize;
}
