'use strict';

const { makeImageCommand } = require('./_imageCommand');
const { resize } = require('../../src/media/imageOps');
const { CommandError } = require('../../src/commands/helpers');

module.exports = makeImageCommand({
    name: 'resize',
    aliases: ['حجم', 'كبر', 'صغر'],
    description: 'Resize an image. Usage: resize 800x600 or resize 50%',
    usage: 'resize 800x600 | 50%',
    outputMime: 'image/png',
    async run({ media, argsText }) {
        if (!argsText) throw new CommandError('missing size', 'اكتب المقاس: `!resize 800x600` أو `!resize 50%`');
        const percent = argsText.match(/^(\d{1,3})%$/);
        let width;
        let height;
        if (percent) {
            const ratio = Number(percent[1]);
            if (ratio < 5 || ratio > 300) throw new CommandError('bad percent', 'النسبة لازم تكون بين 5% و300%.');
            const sharp = require('sharp');
            const meta = await sharp(media.buffer, { failOn: 'none' }).metadata();
            width = Math.max(1, Math.round(meta.width * ratio / 100));
            height = Math.max(1, Math.round(meta.height * ratio / 100));
        } else {
            const match = argsText.match(/^(\d{1,4})\s*[x×]\s*(\d{1,4})$/i);
            if (!match) throw new CommandError('bad size', 'المقاس لازم يكون مثل 800x600.');
            width = Number(match[1]);
            height = Number(match[2]);
            if (width < 1 || height < 1 || width > 4096 || height > 4096) {
                throw new CommandError('bad size', 'المقاس لازم يكون بين 1 و4096 بكسل.');
            }
        }
        return { buffer: await resize(media.buffer, { width, height }) };
    }
});
