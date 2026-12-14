const { defineConfig } = require('@playwright/test');
const path = require('node:path');

module.exports = defineConfig({
    testDir: '.',
    use: {
        baseURL: 'http://127.0.0.1:8081',
        viewport: { width: 390, height: 844 },
        hasTouch: true
    },
    webServer: {
        command: 'python3 -m http.server 8081 --bind 127.0.0.1',
        cwd: path.resolve(__dirname, '..'),
        url: 'http://127.0.0.1:8081',
        reuseExistingServer: !process.env.CI
    }
});
