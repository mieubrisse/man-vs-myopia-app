import { defineConfig } from 'vitest/config'
import react from '@vitejs/plugin-react'

// https://vite.dev/config/
export default defineConfig({
    plugins: [react()],
    // rules-tests/ needs the Firebase emulators, so it runs only under `make test-rules`.
    test: { include: ['src/**/*.test.{ts,tsx}'] },
})
