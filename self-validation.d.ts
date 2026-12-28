// Host APIs used by Author that older workspace type shims do not declare.
declare module "node:fs" {
  function writeSync(fd: number, buffer: Uint8Array, offset: number, length: number): number;
  interface BigIntStats {
    dev: bigint;
    ino: bigint;
    mode: bigint;
    nlink: bigint;
    size: bigint;
    mtimeNs: bigint;
    ctimeNs: bigint;
    isFile(): boolean;
    isDirectory(): boolean;
  }
}

declare module "node:fs/promises" {
  interface FileHandle {
    readonly fd: number;
    stat(options: { bigint: true }): Promise<import("node:fs").BigIntStats>;
    stat(): Promise<{ nlink: number; isFile(): boolean }>;
    read(buffer: Uint8Array, offset: number, length: number, position: number): Promise<{ bytesRead: number }>;
    writeFile(data: Uint8Array): Promise<void>;
    chmod(mode: number): Promise<void>;
    close(): Promise<void>;
  }
}

declare module "bun:ffi" {
  type Pointer = number & { readonly __ffiPointer: unique symbol };
  export const FFIType: { i32: number; ptr: number; u32: number };
  export function ptr(buffer: ArrayBufferView): Pointer;
  export const read: { i32(pointer: Pointer): number };
  export function dlopen(name: string, symbols: {
    renameat2: { args: number[]; returns: number };
    __errno_location: { args: number[]; returns: number };
  }): {
    symbols: {
      renameat2(oldFd: number, oldPath: Pointer, newFd: number, newPath: Pointer, flags: number): number;
      __errno_location(): Pointer | null;
    };
    close(): void;
  };
}
