'use strict';

const { makeConvertCommand } = require('./_convert');
const { toAudio } = require('../../src/media/video');

module.exports = makeConvertCommand({
    name: 'toaudio',
    aliases: ['لصوت', 'صوت'],
    description: 'Convert a video/audio file to m4a audio.',
    usage: 'toaudio (reply to media)',
    targetTypes: ['video', 'audio', 'document'],
    convert: file => toAudio(file, { format: 'm4a', bitrate: '128k' }),
    sendAs: 'audio',
    outputMime: 'audio/mp4'
});
