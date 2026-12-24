import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import vm from 'node:vm';

function loadDecisionEngine() {
  const htmlPath = path.resolve(process.cwd(), 'index.html');
  const html = fs.readFileSync(htmlPath, 'utf8');
  const match = html.match(/<script id="decision-engine">([\s\S]*?)<\/script>/);
  assert.ok(match, 'Expected <script id="decision-engine"> in index.html');

  const moduleObj: { exports: Record<string, any> } = { exports: {} };
  const context = vm.createContext({ module: moduleObj, exports: moduleObj.exports, Map, Math, Number, Boolean, Array, parseInt, parseFloat });
  vm.runInContext(match[1], context, { filename: 'index.html#decision-engine' });
  return moduleObj.exports;
}

const {
  GUELMIM_CONFIG,
  evaluateGuelmimDecision,
  getWindDirectionArabic,
  getAqiRating,
  selectWeatherScene,
  computeCelestialState,
  mergeOpenMeteoData,
  GUELMIM_BOUNDS,
  GUELMIM_LANDMARKS,
  GUELMIM_WADI_OUM_LAACHAR,
  GUELMIM_WADI_HOUDA,
  GUELMIM_WADI_SIYAD,
  GUELMIM_FLOOD_ZONES,
  describeNearestGuelmimPlace,
  parseGuelmimCoordsInput,
  isInsideGuelmim,
  scoreRouteForGuelmim,
  classifyGuelmimRoutes,
} = loadDecisionEngine();

test('Guelmim coordinates and timezone are fixed correctly', () => {
  assert.equal(GUELMIM_CONFIG.latitude, 28.9870);
  assert.equal(GUELMIM_CONFIG.longitude, -10.0574);
  assert.equal(GUELMIM_CONFIG.timezone, 'Africa/Casablanca');
  assert.ok(GUELMIM_CONFIG.weatherUrl.includes('latitude=28.9870'));
  assert.ok(GUELMIM_CONFIG.weatherUrl.includes('longitude=-10.0574'));
  assert.equal(GUELMIM_CONFIG.model, 'ecmwf_ifs');
  assert.ok(GUELMIM_CONFIG.weatherUrl.includes('models=ecmwf_ifs'));
  assert.ok(GUELMIM_CONFIG.weatherUrl.includes('wind_speed_unit=kmh'));
  assert.ok(GUELMIM_CONFIG.weatherUrl.includes('cloud_cover'));
  assert.ok(GUELMIM_CONFIG.airQualityUrl.includes('uv_index'));
  assert.ok(GUELMIM_CONFIG.weatherUrl.includes('daily=sunrise,sunset'));
  assert.ok(GUELMIM_CONFIG.airQualityUrl.includes('Africa%2FCasablanca'));
});

test('Going-out decision: GREEN (أخضر) when gusts < 45, wind < 30, and PM10 < 100', () => {
  const res = evaluateGuelmimDecision({ temp: 22, pm10: 32, windSpeed: 14, windGusts: 21, uv: 4, precipProb: 5, isDay: true });
  assert.equal(res.decision.level, 'go');
  assert.equal(res.decision.colorName, 'أخضر');
  assert.equal(res.decision.title, 'اخرج براحتك');
  assert.equal(res.clothing.needsWindbreaker, false);
});

test('Going-out decision: YELLOW (أصفر) matches Morocco DGM local wind/dust vigilance (45-79 km/h gusts)', () => {
  const guelmimLive = evaluateGuelmimDecision({ temp: 20, pm10: 421, windSpeed: 44, windGusts: 77, uv: 4.7, precipProb: 0, isDay: true });
  assert.equal(guelmimLive.decision.level, 'yellow');
  assert.equal(guelmimLive.decision.colorName, 'أصفر');
  assert.equal(guelmimLive.decision.title, 'اخرج مع الانتباه');
  assert.equal(guelmimLive.clothing.needsWindbreaker, true);

  const gust45 = evaluateGuelmimDecision({ temp: 22, pm10: 25, windSpeed: 24, windGusts: 45, uv: 2, precipProb: 0, isDay: true });
  assert.equal(gust45.decision.level, 'yellow');

  const dust120 = evaluateGuelmimDecision({ temp: 22, pm10: 120, windSpeed: 12, windGusts: 20, uv: 2, precipProb: 0, isDay: true });
  assert.equal(dust120.decision.level, 'yellow');
});

test('Going-out decision: ORANGE (برتقالي) when gusts 80-99, wind 55-74, or PM10 500-899', () => {
  const gusts85 = evaluateGuelmimDecision({ temp: 22, pm10: 200, windSpeed: 45, windGusts: 85, uv: 2, precipProb: 0, isDay: true });
  assert.equal(gusts85.decision.level, 'caution');
  assert.equal(gusts85.decision.colorName, 'برتقالي');
  assert.equal(gusts85.decision.title, 'قلّل من التنقلات');

  const heavyDust = evaluateGuelmimDecision({ temp: 26, pm10: 620, windSpeed: 30, windGusts: 42, uv: 5, precipProb: 0, isDay: true });
  assert.equal(heavyDust.decision.level, 'caution');
  assert.equal(heavyDust.decision.colorName, 'برتقالي');
});

test('Going-out decision: RED (أحمر) only for extreme gusts >= 100, wind >= 75, or PM10 >= 900', () => {
  const extremeGusts = evaluateGuelmimDecision({ temp: 18, pm10: 300, windSpeed: 65, windGusts: 105, uv: 2, precipProb: 10, isDay: true });
  assert.equal(extremeGusts.decision.level, 'avoid');
  assert.equal(extremeGusts.decision.colorName, 'أحمر');
  assert.equal(extremeGusts.decision.title, 'يُفضّل البقاء بالداخل');
  assert.equal(extremeGusts.clothing.needsWindbreaker, true);
  assert.equal(extremeGusts.clothing.windbreakerText, 'يُنصح بطبقة خارجية واقية من الرياح (Coupe-vent)');

  const extremeDust = evaluateGuelmimDecision({ temp: 30, pm10: 950, windSpeed: 40, windGusts: 60, uv: 6, precipProb: 0, isDay: true });
  assert.equal(extremeDust.decision.level, 'avoid');
  assert.equal(extremeDust.decision.colorName, 'أحمر');
});

test('Clothing recommendations match all Guelmim temperature brackets', () => {
  assert.equal(
    evaluateGuelmimDecision({ temp: 9, pm10: 20, windSpeed: 10 }).clothing.title,
    'لباس شتوي ثقيل (معطف أو سترة سميكة)'
  );
  assert.equal(
    evaluateGuelmimDecision({ temp: 12, pm10: 20, windSpeed: 10 }).clothing.title,
    'لباس متوسط (سترة خفيفة أو هودي، الجو بارد نسبياً)'
  );
  assert.equal(
    evaluateGuelmimDecision({ temp: 18.5, pm10: 20, windSpeed: 10 }).clothing.title,
    'لباس متوسط (سترة خفيفة أو هودي، الجو بارد نسبياً)'
  );
  assert.equal(
    evaluateGuelmimDecision({ temp: 19, pm10: 20, windSpeed: 10 }).clothing.title,
    'لباس خفيف ومريح (قميص بأكمام طويلة أو تيشيرت)'
  );
  assert.equal(
    evaluateGuelmimDecision({ temp: 25, pm10: 20, windSpeed: 10 }).clothing.title,
    'لباس خفيف ومريح (قميص بأكمام طويلة أو تيشيرت)'
  );
  assert.equal(
    evaluateGuelmimDecision({ temp: 26, pm10: 20, windSpeed: 10 }).clothing.title,
    'لباس صيفي خفيف وقطني بألوان فاتحة'
  );
});

test('Accessories logic matches UV, PM10, wind, and rain thresholds', () => {
  const calmNight = evaluateGuelmimDecision({ temp: 16, pm10: 25, windSpeed: 10, windGusts: 15, uv: 0, precipProb: 10, isDay: false });
  assert.equal(calmNight.accessories.every((a: any) => !a.needed), true);

  const highUvDay = evaluateGuelmimDecision({ temp: 27, pm10: 30, windSpeed: 10, windGusts: 15, uv: 6.5, precipProb: 0, isDay: true });
  const byIdHigh = Object.fromEntries(highUvDay.accessories.map((a: any) => [a.id, a]));
  assert.equal(byIdHigh.sunglasses.needed, true);
  assert.equal(byIdHigh.sunglasses.status, 'ضرورية');
  assert.equal(byIdHigh.sunscreen.needed, true);
  assert.equal(byIdHigh.sunscreen.status, 'يُنصح به');
  assert.equal(byIdHigh.mask.needed, false);
  assert.equal(byIdHigh.umbrella.needed, false);

  const dustyEvening = evaluateGuelmimDecision({ temp: 20, pm10: 180, windSpeed: 18, windGusts: 26, uv: 0, precipProb: 45, isDay: false });
  const byIdDust = Object.fromEntries(dustyEvening.accessories.map((a: any) => [a.id, a]));
  assert.equal(byIdDust.sunglasses.needed, true);
  assert.equal(byIdDust.sunglasses.status, 'مفيدة لحماية العين من الغبار');
  assert.equal(byIdDust.mask.needed, true);
  assert.equal(byIdDust.mask.status, 'موصى بها للحساسين');
  assert.equal(byIdDust.umbrella.needed, true);
  assert.equal(byIdDust.umbrella.status, 'خذها معك');
  assert.equal(byIdDust.sunscreen.needed, false);
});

test('Wind direction highlights east/southeast Chergui wind accurately', () => {
  assert.equal(getWindDirectionArabic(0), 'شمالية');
  assert.equal(getWindDirectionArabic(90), 'شرقية (شركي)');
  assert.equal(getWindDirectionArabic(135), 'جنوبية شرقية (شركي)');
  assert.equal(getWindDirectionArabic(270), 'غربية');
  assert.equal(getAqiRating(35).label, 'ممتاز');
  assert.equal(getAqiRating(120).label, 'غير صحي للحساسين');
});

test('mergeOpenMeteoData aligns 48 hours by timestamp and computes preset indices', () => {
  const times: string[] = [];
  for (let d = 24; d <= 25; d++) {
    for (let h = 0; h < 24; h++) {
      times.push(`2026-12-${d}T${String(h).padStart(2, '0')}:00`);
    }
  }
  const weatherJson = {
    current: { temperature_2m: 23.4, apparent_temperature: 22.8, relative_humidity_2m: 40, wind_speed_10m: 12, wind_gusts_10m: 19, wind_direction_10m: 95, uv_index: 4.5, weather_code: 0, is_day: 1 },
    hourly: {
      time: times,
      temperature_2m: times.map((_, i) => 15 + (i % 12)),
      apparent_temperature: times.map((_, i) => 14 + (i % 12)),
      relative_humidity_2m: times.map(() => 45),
      wind_speed_10m: times.map(() => 15),
      wind_gusts_10m: times.map(() => 22),
      wind_direction_10m: times.map(() => 315),
      uv_index: times.map(() => 2),
      precipitation_probability: times.map(() => 10),
      weather_code: times.map(() => 1),
      is_day: times.map((_, i) => ((i % 24) >= 7 && (i % 24) < 19 ? 1 : 0)),
    },
  };
  const aqJson = {
    current: { pm10: 61, pm2_5: 22.5, us_aqi: 78, dust: 48 },
    hourly: {
      time: [...times].reverse(), // verify Map alignment regardless of order
      pm10: times.map(() => 30),
      pm2_5: times.map(() => 12),
      us_aqi: times.map(() => 42),
      dust: times.map(() => 20),
    },
  };

  const merged = mergeOpenMeteoData(weatherJson, aqJson, '2026-12-24T11:00');
  assert.equal(merged.hourly.length, 48);
  assert.equal(merged.nowIndex, 11);
  assert.equal(merged.hourly[11].temp, 23.4);
  assert.equal(merged.hourly[11].pm10, 61);
  assert.equal(merged.presets.today17, 17);
  assert.equal(merged.presets.tomorrow08, 32);
  assert.equal(merged.presets.tomorrow14, 38);
});

test('selectWeatherScene picks the correct Guelmim desert scene and atmospheric flags', () => {
  const rain = selectWeatherScene({ temp: 16, pm10: 120, windSpeed: 30, windGusts: 45, precipProb: 80, weatherCode: 61, isDay: true });
  assert.equal(rain.key, 'rain');
  assert.ok(rain.image.includes('guelmim_rain_'));
  assert.equal(rain.effects.storm, false);

  const storm = selectWeatherScene({ temp: 18, pm10: 20, windSpeed: 22, windGusts: 35, precipProb: 90, weatherCode: 95, isDay: false });
  assert.equal(storm.key, 'rain');
  assert.equal(storm.effects.storm, true);
  assert.equal(storm.effects.isNight, true);

  const dustWind = selectWeatherScene({ temp: 20, pm10: 438, windSpeed: 45, windGusts: 77, windDirection: 95, precipProb: 0, weatherCode: 0, isDay: true });
  assert.equal(dustWind.key, 'dust_wind');
  assert.ok(dustWind.image.includes('guelmim_dust_wind_'));
  assert.equal(dustWind.effects.windFromEast, true);
  assert.equal(dustWind.effects.dustDensity, 1);

  const clearNight = selectWeatherScene({ temp: 9, pm10: 20, windSpeed: 10, windGusts: 16, precipProb: 5, weatherCode: 0, isDay: false });
  assert.equal(clearNight.key, 'clear_night');
  assert.ok(clearNight.image.includes('guelmim_clear_night_'));
  assert.equal(clearNight.effects.frost, true);

  const cloudy = selectWeatherScene({ temp: 21, pm10: 22, windSpeed: 14, windGusts: 20, precipProb: 15, weatherCode: 3, isDay: true });
  assert.equal(cloudy.key, 'cloudy');
  assert.ok(cloudy.image.includes('guelmim_cloudy_'));

  const hotSun = selectWeatherScene({ temp: 33, pm10: 30, windSpeed: 12, windGusts: 18, precipProb: 0, weatherCode: 0, isDay: true });
  assert.equal(hotSun.key, 'hot_sun');
  assert.ok(hotSun.image.includes('guelmim_hot_sun_'));

  const clearDay = selectWeatherScene({ temp: 22, pm10: 20, windSpeed: 10, windGusts: 15, precipProb: 0, weatherCode: 0, isDay: true });
  assert.equal(clearDay.key, 'clear_day');
  assert.ok(clearDay.image.includes('guelmim_clear_day_'));
  assert.equal(clearDay.effects.frost, false);
});

test('computeCelestialState tracks sun position across all times of day and gates stars 100% by weather', () => {
  const sunriseHour = 8.0;
  const sunsetHour = 18.5;

  const dawn = computeCelestialState({ hour: 7.8, isDay: false, sunriseHour, sunsetHour, cloudCover: 5, pm10: 15 });
  const morning = computeCelestialState({ hour: 9.5, isDay: true, sunriseHour, sunsetHour, cloudCover: 5, pm10: 15 });
  const noon = computeCelestialState({ hour: 13.25, isDay: true, sunriseHour, sunsetHour, cloudCover: 5, pm10: 15 });
  const afternoon = computeCelestialState({ hour: 16.0, isDay: true, sunriseHour, sunsetHour, cloudCover: 5, pm10: 15 });
  const sunset = computeCelestialState({ hour: 18.2, isDay: true, sunriseHour, sunsetHour, cloudCover: 5, pm10: 15 });
  const clearNight = computeCelestialState({ hour: 22.0, isDay: false, sunriseHour, sunsetHour, cloudCover: 5, pm10: 15 });
  const cloudyNight = computeCelestialState({ hour: 22.0, isDay: false, sunriseHour, sunsetHour, cloudCover: 90, pm10: 15 });
  const partlyCloudyNight = computeCelestialState({ hour: 22.0, isDay: false, sunriseHour, sunsetHour, cloudCover: 40, pm10: 15 });
  const rainNight = computeCelestialState({ hour: 22.0, isDay: false, sunriseHour, sunsetHour, cloudCover: 95, pm10: 10, weatherCode: 63, precipProb: 85 });
  const dustyNight = computeCelestialState({ hour: 22.0, isDay: false, sunriseHour, sunsetHour, cloudCover: 10, pm10: 380 });

  assert.equal(dawn.phase, 'dawn');
  assert.equal(morning.phase, 'morning');
  assert.equal(noon.phase, 'noon');
  assert.equal(afternoon.phase, 'afternoon');
  assert.equal(sunset.phase, 'sunset');
  assert.equal(clearNight.phase, 'night');

  // Sun moves from right (East) -> left (West) and peaks highest at noon
  assert.ok(morning.sunPos.xNorm > noon.sunPos.xNorm);
  assert.ok(noon.sunPos.xNorm > afternoon.sunPos.xNorm);
  assert.ok(afternoon.sunPos.xNorm > sunset.sunPos.xNorm);
  assert.ok(noon.sunPos.yNorm < morning.sunPos.yNorm);
  assert.ok(noon.sunPos.yNorm < afternoon.sunPos.yNorm);
  assert.ok(noon.sunPos.yNorm < sunset.sunPos.yNorm);

  // Stars appear strongly ONLY on clear dark nights and vanish on cloudy/rainy/heavily dusty nights or daytime
  assert.equal(morning.starVisibility, 0);
  assert.equal(noon.starVisibility, 0);
  assert.equal(afternoon.starVisibility, 0);
  assert.ok(clearNight.starVisibility > 0.88);
  assert.ok(partlyCloudyNight.starVisibility > 0.25 && partlyCloudyNight.starVisibility < 0.65);
  assert.equal(cloudyNight.starVisibility, 0);
  assert.equal(rainNight.starVisibility, 0);
  assert.equal(dustyNight.starVisibility, 0);

  // Night darkness applies across ALL night weather states (including dusty & cloudy nights)
  assert.equal(clearNight.isDark, true);
  assert.equal(cloudyNight.isDark, true);
  assert.equal(rainNight.isDark, true);
  assert.equal(dustyNight.isDark, true);

  // Scene labels accurately describe night dust, night clouds, and afternoon/sunset
  const nightDustScene = selectWeatherScene({ hour: 23, isDay: false, sunriseHour, sunsetHour, cloudCover: 10, pm10: 380, windSpeed: 38, windGusts: 62 });
  assert.equal(nightDustScene.key, 'dust_wind');
  assert.equal(nightDustScene.celestial.isDark, true);
  assert.equal(nightDustScene.celestial.sunVisibility, 0);
  assert.equal(nightDustScene.label, 'ليل مغبر برياح شركي');

  const nightCloudyScene = selectWeatherScene({ hour: 23, isDay: false, sunriseHour, sunsetHour, cloudCover: 85, pm10: 20, windSpeed: 10, windGusts: 16 });
  assert.equal(nightCloudyScene.key, 'cloudy');
  assert.equal(nightCloudyScene.celestial.isDark, true);
  assert.equal(nightCloudyScene.celestial.starVisibility, 0);
  assert.equal(nightCloudyScene.label, 'ليل غائم فوق كلميم');
});

test('Decision reason separates sustained wind from intermittent gusts and dust scene avoids false alarm on mild gusts', () => {
  const calmSustainedMildGust = evaluateGuelmimDecision({
    temp: 20,
    pm10: 25,
    windSpeed: 19,
    windGusts: 48,
    uv: 2,
    precipProb: 0,
    isDay: true,
  });
  assert.equal(calmSustainedMildGust.decision.level, 'yellow');
  assert.ok(calmSustainedMildGust.decision.reason.includes('19'));
  assert.ok(calmSustainedMildGust.decision.reason.includes('48'));
  assert.ok(calmSustainedMildGust.decision.reason.includes('متقطعة'));

  const calmWith37Gust = selectWeatherScene({
    temp: 18,
    pm10: 25,
    windSpeed: 21,
    windGusts: 37,
    precipProb: 0,
    weatherCode: 0,
    isDay: false,
  });
  assert.equal(calmWith37Gust.key, 'clear_night');
});

test('mergeOpenMeteoData anchors nowIndex to Open-Meteo current.time and backfills null ECMWF uv_index from air-quality API', () => {
  const times: string[] = [];
  for (let d = 24; d <= 25; d++) {
    for (let h = 0; h < 24; h++) {
      times.push(`2026-12-${d}T${String(h).padStart(2, '0')}:00`);
    }
  }
  const weatherJson = {
    current: {
      time: '2026-12-24T19:15',
      temperature_2m: 17.5,
      wind_speed_10m: 21.3,
      wind_gusts_10m: 37.4,
      uv_index: null,
      is_day: 0,
    },
    hourly: {
      time: times,
      temperature_2m: times.map(() => 18),
      wind_speed_10m: times.map(() => 15),
      wind_gusts_10m: times.map(() => 25),
      uv_index: times.map(() => null),
      precipitation_probability: times.map(() => 0),
      weather_code: times.map(() => 0),
      is_day: times.map(() => 0),
    },
  };
  const aqJson = {
    current: { time: '2026-12-24T19:00', pm10: 60, pm2_5: 18, us_aqi: 70, dust: 40, uv_index: 0.4 },
    hourly: {
      time: times,
      pm10: times.map(() => 50),
      pm2_5: times.map(() => 15),
      us_aqi: times.map(() => 60),
      dust: times.map(() => 30),
      uv_index: times.map((_, i) => (i === 12 ? 4.2 : 0)),
    },
  };

  // Deliberately pass a mismatched client clock hour to verify current.time takes precedence
  const merged = mergeOpenMeteoData(weatherJson, aqJson, '2026-12-24T16:00');
  assert.equal(merged.nowIndex, 19);
  assert.equal(merged.meta.nowMatchedBy, 'current');
  assert.equal(merged.meta.currentTime, '2026-12-24T19:15');
  assert.equal(merged.meta.weatherModel, 'ecmwf_ifs');
  assert.equal(merged.hourly[19].uv, 0.4);
  assert.equal(merged.hourly[12].uv, 4.2);

  // If neither current.time nor client clock matches exactly, fall back to closest timestamp instead of index 0
  const closest = mergeOpenMeteoData({ ...weatherJson, current: undefined }, aqJson, '2026-12-24T19:30');
  assert.equal(closest.nowIndex, 19);
  assert.equal(closest.meta.nowMatchedBy, 'closest');
});

test('Guelmim route bounds lock strictly to Guelmim city and verify landmarks and wadi polyline', () => {
  assert.ok(GUELMIM_LANDMARKS.length >= 10);
  assert.ok(GUELMIM_WADI_OUM_LAACHAR.length >= 20);
  for (const lm of GUELMIM_LANDMARKS) {
    assert.equal(isInsideGuelmim(lm.lat, lm.lon), true, `Expected landmark ${lm.id} inside Guelmim`);
  }
  // Outside cities (Agadir, Tan-Tan, Casablanca) must be rejected
  assert.equal(isInsideGuelmim(30.4278, -9.5981), false);
  assert.equal(isInsideGuelmim(28.4380, -11.1032), false);
  assert.equal(isInsideGuelmim(33.5731, -7.5898), false);
  assert.ok(GUELMIM_BOUNDS.north > GUELMIM_BOUNDS.south);
});

test('scoreRouteForGuelmim penalizes Oued Oum Laachar crossings heavily during rain and stays dry when precip is 0', () => {
  const crossingWadi = [
    [29.0020, -10.0560],
    [29.0012, -10.06165], // directly on Oued Oum Laachar
    [29.0014, -10.0725],
  ];
  const eastDryZone = [
    [28.9872, -10.0579],
    [28.9885, -10.0500],
    [28.9904, -10.0429],
  ];

  const dryScore = scoreRouteForGuelmim(crossingWadi, { windSpeed: 10, windGusts: 15, windDirection: 90, pm10: 20, precipProb: 0, weatherCode: 0, isDay: true }, 1800);
  assert.equal(dryScore.floodRisk, 0);
  assert.equal(dryScore.isRainActive, false);

  const rainyWadiScore = scoreRouteForGuelmim(crossingWadi, { windSpeed: 18, windGusts: 28, windDirection: 270, pm10: 20, precipProb: 80, weatherCode: 63, isDay: true }, 1800);
  const rainyEastScore = scoreRouteForGuelmim(eastDryZone, { windSpeed: 18, windGusts: 28, windDirection: 270, pm10: 20, precipProb: 80, weatherCode: 63, isDay: true }, 1800);
  assert.ok(rainyWadiScore.floodRisk >= 55);
  assert.ok(rainyWadiScore.totalRisk > rainyEastScore.totalRisk);
});

test('classifyGuelmimRoutes marks safest route GREEN and riskier exposed/flood route AVOID/WARN', () => {
  const routes = [
    {
      name: 'wadicross',
      distance: 2100,
      coords: [
        [29.0020, -10.0560],
        [29.0012, -10.06165],
        [29.0014, -10.0725],
      ],
    },
    {
      name: 'sheltered_east',
      distance: 2200,
      coords: [
        [28.98724, -10.05796],
        [28.9895, -10.0565],
        [28.9920, -10.0550],
      ],
    },
  ];
  const classified = classifyGuelmimRoutes(routes, {
    windSpeed: 38,
    windGusts: 58,
    windDirection: 95,
    pm10: 240,
    precipProb: 75,
    weatherCode: 63,
    isDay: true,
  });

  assert.equal(classified.length, 2);
  assert.equal(classified[0].name, 'sheltered_east');
  assert.equal(classified[0].status, 'safe');
  assert.equal(classified[0].color, '#16A34A');
  assert.equal(classified[1].name, 'wadicross');
  assert.equal(classified[1].status, 'avoid');
  assert.equal(classified[1].color, '#DC2626');
  assert.ok(classified[1].reason.includes('واد أم العشار'));
});

test('No <select> dropdowns remain in Safe Route Map section and all Guelmim flood zones are verified', () => {
  const html = fs.readFileSync(path.resolve(process.cwd(), 'index.html'), 'utf8');
  const secMatch = html.match(/id="safeRouteSection"([\s\S]*?)<\/section>/);
  assert.ok(secMatch, 'Expected #safeRouteSection');
  assert.equal(secMatch[1].includes('<select'), false, 'Expected zero <select> elements in safeRouteSection');
  assert.ok(secMatch[1].includes('routeOriginInput'));
  assert.ok(secMatch[1].includes('routeDestInput'));

  assert.ok(GUELMIM_WADI_HOUDA.length >= 10);
  assert.ok(GUELMIM_WADI_SIYAD.length >= 5);
  const zoneIds = GUELMIM_FLOOD_ZONES.map((z: any) => z.id);
  assert.ok(zoneIds.includes('oued_oum_laachar'));
  assert.ok(zoneIds.includes('oued_houda'));
  assert.ok(zoneIds.includes('oued_siyad'));
  assert.ok(zoneIds.includes('tayert_under'));
  assert.ok(zoneIds.includes('rue_oued_corniche'));
  assert.ok(zoneIds.includes('far_central_pooling'));
});

test('Flood-prone streets (Tayert underpass & Rue Oued/Corniche) trigger possibleClosure alert during heavy rain only', () => {
  const tayertRoute = [
    [28.9990, -10.0435],
    [28.99563, -10.04475],
    [28.99045, -10.04292],
  ];
  const rueOuedRoute = [
    [28.9990, -10.0615],
    [28.99676, -10.06332],
    [28.99175, -10.06641],
  ];

  const dry = scoreRouteForGuelmim(tayertRoute, { windSpeed: 10, windGusts: 16, windDirection: 90, pm10: 25, precipProb: 0, weatherCode: 0, isDay: true }, 1100);
  assert.equal(dry.floodRisk, 0);
  assert.equal(dry.possibleClosure, false);

  const heavyTayert = scoreRouteForGuelmim(tayertRoute, { windSpeed: 28, windGusts: 45, windDirection: 90, pm10: 25, precipProb: 85, weatherCode: 65, isDay: true }, 1100);
  assert.equal(heavyTayert.possibleClosure, true);
  assert.ok(heavyTayert.hitFloodZones.some((z: any) => z.id === 'tayert_under'));

  const heavyRueOued = scoreRouteForGuelmim(rueOuedRoute, { windSpeed: 28, windGusts: 45, windDirection: 90, pm10: 25, precipProb: 85, weatherCode: 65, isDay: true }, 1100);
  assert.equal(heavyRueOued.possibleClosure, true);
  assert.ok(heavyRueOued.hitFloodZones.some((z: any) => z.id === 'rue_oued_corniche'));

  // Helper checks
  const inside = parseGuelmimCoordsInput('28.9904, -10.0429');
  assert.equal(inside.inside, true);
  const outside = parseGuelmimCoordsInput('30.4278, -9.5981');
  assert.equal(outside.inside, false);
  const label = describeNearestGuelmimPlace(28.99045, -10.04292);
  assert.ok(label.includes('تيرت'));
});
