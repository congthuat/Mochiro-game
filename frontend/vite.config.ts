import viteErrorReporter from "./.vulcan-error-reporter.js";
import path from 'path'
import { defineConfig } from 'vite'
import react from '@vitejs/plugin-react'
import tailwindcss from '@tailwindcss/vite'


// The entry boots by dynamically importing React and then the App chunk (the cold-start guard),
// which the browser only discovers one round-trip at a time. Preload both from the HTML so the
// hub's first paint does not wait on that waterfall; the game chunks stay lazy.
const preloadHubChunks = {
  name: 'preload-hub-chunks',
  apply: 'build' as const,
  transformIndexHtml(html: string, ctx: { bundle?: Record<string, unknown> }) {
    if (!ctx.bundle || !(process.env.BASE_PATH || '').startsWith('/')) return html
    const wanted = Object.keys(ctx.bundle).filter((f) => /assets\/(vendor-react|App)-[^/]+\.js$/.test(f))
    const tags = wanted.map((f) => `    <link rel="modulepreload" crossorigin href="/${f}">`).join('\n')
    return tags ? html.replace('</head>', `${tags}\n  </head>`) : html
  },
}

export default defineConfig(({ command }) => {
  const frontendPort = Number.parseInt(process.env.PORT || '', 10)
  const backendPort = Number.parseInt(process.env.BACKEND_PORT || '', 10)
  const base = process.env.BASE_PATH || './'
  const hasAbsBase = base.startsWith('/')
  const apiBasePrefix = hasAbsBase ? base.replace(/\/$/, '') : ''

  const backendProxy = {
    target: `http://127.0.0.1:${backendPort}`,
    changeOrigin: true,
    ...(hasAbsBase && {
      rewrite: (requestPath: string) => requestPath.replace(base, '/'),
    }),
  }

  return {
    cacheDir: process.env.VITE_CACHE_DIR || 'node_modules/.vite',
    plugins: [
      // The platform's error reporter posts to a studio-only endpoint and injects an inline script: dev only.
      ...(command === 'serve' ? [viteErrorReporter({ vulcanDir: "/workspaces/.vulcan" })] : []),
      react(),
      tailwindcss(),
      preloadHubChunks,
    ],
    server: {
      allowedHosts: true,
      host: '0.0.0.0',
      port: frontendPort || undefined,
      proxy: {
        [`${apiBasePrefix}/api`]: backendProxy,
      },
      hmr: {
        path: 'ws/vite-hmr',
      },
    },
    resolve: {
      alias: {
        '@': path.resolve(__dirname, './src'),
      },
      dedupe: ['react', 'react-dom'],
      preserveSymlinks: true,
    },
    optimizeDeps: {
      include: [
        'react',
        'react-dom',
        'react-dom/client',
        'react/jsx-dev-runtime',
        'react/jsx-runtime',
        '@tanstack/react-query',
        '@tanstack/query-core',
      ],
    },
    build: {
      rollupOptions: {
        output: {
          // Libraries that change rarely go in chunks of their own, so a new game build does not
          // make returning players download three.js again.
          manualChunks(id: string) {
            if (!id.includes('node_modules')) return undefined
            if (/node_modules\/three\//.test(id)) return 'vendor-three'
            if (/node_modules\/(react|react-dom|scheduler)\//.test(id)) return 'vendor-react'
            return undefined
          },
        },
      },
    },
    assetsInclude: ['**/*.glb'],
    base,
  }
})
