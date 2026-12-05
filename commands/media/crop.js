'use strict';

const { makeImageCommand } = require('./_imageCommand');
const { cropSquare, cropTo } = require('../../src/media/imageOps');
const { CommandError } = require('../../src/commands/helpers');

module.exports = makeImageCommand({
    name: 'crop',
    aliases: ['قص', 'قصص'],
    description: 'Crop an image to a square or exact size. Usage: crop 512 or crop 800x600',
    usage: 'crop 512 | 800x600',
    async run({ media, argsText }) {
        const value = argsText || '512';
        const pair = value.match(/^(\d{1,4})\s*[x×]\s*(\d{1,4})$/i);
        if (pair) {
            const width = Number(pair[1]);
            const height = Number(pair[2]);
            if (width < 1 || height < 1 || width > 4096 || height > 4096) {
                throw new CommandError('bad size', 'المقاس لازم يكون بين 1 و4096 بكسل.');
            }
            return { buffer: await cropTo(media.buffer, width, height) };
        }
        const size = Number(value);
        if (!Number.isInteger(size) || size < 32 || size > 4096) {
            throw new CommandError('bad size', 'اكتب مقاس مربع بين 32 و4096، مثل `!crop 512`.');
        }
        return { buffer: await cropSquare(media.buffer, size) };
    }
});
