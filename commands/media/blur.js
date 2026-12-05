'use strict';

const { makeImageCommand } = require('./_imageCommand');
const { blur } = require('../../src/media/imageOps');

module.exports = makeImageCommand({
    name: 'blur',
    aliases: ['ضباب', 'بلور'],
    description: 'Blur an image. Usage: blur [strength]',
    usage: 'blur [1-100]',
    async run({ media, argsText }) {
        const value = Number(argsText) || 10;
        return { buffer: await blur(media.buffer, Math.min(100, Math.max(0.3, value))) };
    }
});
