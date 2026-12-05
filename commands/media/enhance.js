'use strict';

const { makeImageCommand } = require('./_imageCommand');
const { enhance } = require('../../src/media/imageOps');

module.exports = makeImageCommand({
    name: 'enhance',
    aliases: ['تحسين', 'وضح'],
    description: 'Enhance sharpness, colours and contrast of an image.',
    category: 'media',
    async run({ media }) {
        return { buffer: await enhance(media.buffer) };
    }
});
