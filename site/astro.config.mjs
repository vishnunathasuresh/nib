import { defineConfig } from 'astro/config';

export default defineConfig({
  output: 'static',
  site: 'https://nib.pages.dev',
  compressHTML: true,
  build: {
    assets: '_astro',
    inlineStylesheets: 'auto',
  },
});
