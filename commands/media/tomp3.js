'use strict';

const { makeConvertCommand } = require('./_convert');
const { toAudio } = require('../../src/media/video');

module.exports = makeConvertCommand({
    name: 'tomp3',
    aliases: ['لـmp3', 'ام بي ثري'],
    description: 'Convert a video/audio file to MP3.',
    usage: 'tomp3 (reply to media)',
    targetTypes: ['video', 'audio', 'document'],
    convert: file => toAudio(file, { format: 'mp3', bitrate: '128k' }),
    sendAs: 'audio',
    outputMime: 'audio/mpeg'
});
