// The engine runs in browsers and Node alike, so it avoids depending on DOM or
// Node type packages. `structuredClone` exists in both runtimes.
declare function structuredClone<T>(value: T): T;
