// ecosystem.config.js — PM2 process configuration for 24/7 operation

module.exports = {
    apps: [
        {
            name: 'tread-whatsapp-bot',
            script: './index.js',
            cwd: __dirname,
            instances: 1,
            autorestart: true,
            watch: false,
            max_memory_restart: '1G',
            env: {
                NODE_ENV: 'production'
            }
        }
    ]
};