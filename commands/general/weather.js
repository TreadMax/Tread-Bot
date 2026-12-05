'use strict';

const { safeFetchJson } = require('../../src/utils/safeFetch');

const WEATHER_CODES = {
    0: 'صافي', 1: 'صافي غالبًا', 2: 'غيوم متفرقة', 3: 'غائم',
    45: 'شبورة', 48: 'شبورة متجمدة',
    51: 'رذاذ خفيف', 53: 'رذاذ', 55: 'رذاذ كثيف',
    56: 'رذاذ متجمد خفيف', 57: 'رذاذ متجمد',
    61: 'مطر خفيف', 63: 'مطر', 65: 'مطر غزير',
    66: 'مطر متجمد', 67: 'مطر متجمد غزير',
    71: 'ثلج خفيف', 73: 'ثلج', 75: 'ثلج غزير', 77: 'حبيبات ثلج',
    80: 'زخات مطر خفيفة', 81: 'زخات مطر', 82: 'زخات مطر شديدة',
    85: 'زخات ثلج', 86: 'زخات ثلج شديدة',
    95: 'عاصفة رعدية', 96: 'عاصفة رعدية مع بَرَد', 99: 'عاصفة رعدية شديدة'
};

module.exports = {
    name: 'weather',
    aliases: ['طقس', 'الجو'],
    description: 'Current weather for a city (Open-Meteo, no key needed).',
    usage: 'weather [city]',
    category: 'general',

    async execute(client, message, argsText, ctx) {
        const city = String(argsText || '').trim() || 'الخرطوم';
        if (city.length > 80) {
            await message.reply('اسم المدينة طويل شديد.');
            return;
        }

        try {
            const geocodeUrl = new URL(`${ctx.config.integrations.geocodeBaseUrl}/search`);
            geocodeUrl.searchParams.set('name', city);
            geocodeUrl.searchParams.set('count', '1');
            geocodeUrl.searchParams.set('language', 'ar');
            geocodeUrl.searchParams.set('format', 'json');

            const geo = await safeFetchJson(geocodeUrl.toString(), { timeoutMs: 12000 });
            const place = geo?.results?.[0];
            if (!place) {
                await message.reply(`ما لقيت مدينة باسم "${city}".`);
                return;
            }

            const forecastUrl = new URL(`${ctx.config.integrations.weatherBaseUrl}/forecast`);
            forecastUrl.searchParams.set('latitude', String(place.latitude));
            forecastUrl.searchParams.set('longitude', String(place.longitude));
            forecastUrl.searchParams.set('current', 'temperature_2m,relative_humidity_2m,apparent_temperature,weather_code,wind_speed_10m');
            forecastUrl.searchParams.set('timezone', 'auto');
            const forecast = await safeFetchJson(forecastUrl.toString(), { timeoutMs: 12000 });
            const current = forecast?.current;
            if (!current) {
                await message.reply('خدمة الطقس ما رجعت بيانات هسي.');
                return;
            }

            const units = forecast.current_units || {};
            const description = WEATHER_CODES[current.weather_code] || 'غير معروف';
            const location = [place.name, place.country].filter(Boolean).join(', ');
            await message.reply([
                `🌤️ *الطقس في ${location}*`,
                `الحالة: ${description}`,
                `الحرارة: ${current.temperature_2m}${units.temperature_2m || '°C'} (بتحس بـ ${current.apparent_temperature}${units.apparent_temperature || '°C'})`,
                `الرطوبة: ${current.relative_humidity_2m}${units.relative_humidity_2m || '%'}`,
                `الريح: ${current.wind_speed_10m}${units.wind_speed_10m || ' km/h'}`,
                `التوقيت: ${forecast.timezone || 'auto'}`
            ].join('\n'));
        } catch (error) {
            await message.reply('خدمة الطقس ما ردّت هسي. جرب تاني بعد شوية.');
        }
    }
};
