// ecosystem.config.js — PM2 process configuration for 24/7 operation

module.exports = {
    apps: [
        {
            name: 'tread-whatsapp-bot',
            script: './index.js',
            cwd: __dirname,
            instances: 1,                  // NEVER more than 1: two copies fight over the same WhatsApp session
            autorestart: true,
            watch: false,
            max_memory_restart: '500M',
            restart_delay: 5000,
            env: {
                NODE_ENV: 'production'
            }
        }
    ]
};
