import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';

// base is the GitHub Pages sub-path: https://<user>.github.io/pageforge/
export default defineConfig({
  base: '/pageforge/',
  plugins: [react()],
});
