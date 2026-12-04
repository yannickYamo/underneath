import { defineConfig } from 'vite'
import react from '@vitejs/plugin-react'

// relative base: the build is published as a folder of files
export default defineConfig({ plugins: [react()], base: './' })
