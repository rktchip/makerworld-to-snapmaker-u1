const assert = require('node:assert/strict');
const { readFileSync } = require('node:fs');
const { join } = require('node:path');
const { test } = require('node:test');
const vm = require('node:vm');
const { DOMParser, XMLSerializer } = require('./xml-dom.cjs');

const root = join(__dirname, '..');
const JSZip = require(join(root, 'lib/jszip.min.js'));

const CONVERTER_FILES = [
  'u1_custom_printer_profiles.js',
  'u1_filament_merge.js',
  'u1_system_filament_presets.js',
  'u1_filament_system_map.js',
  'u1_project_merge.js',
  'u1_profile_resolver.js',
  'u1_compatibility.js',
  'u1_model_parser.js',
  'u1_bambu_parser.js',
  'u1_project_parser.js',
  'u1_project_builder.js',
  'u1_3mf_metadata.js',
  'u1_project_report.js',
  'converter.js',
  'u1_error_report.js',
];

const GCODE_KEYS = new Set([
  'filament_start_gcode',
  'filament_end_gcode',
  'change_filament_gcode',
  'layer_change_gcode',
  'machine_end_gcode',
  'machine_pause_gcode',
  'machine_start_gcode',
  'template_custom_gcode',
  'printing_by_object_gcode',
  'before_layer_change_gcode',
  'time_lapse_gcode',
]);

function loadConverterContext() {
  const context = {
    console,
    JSZip,
    DOMParser,
    XMLSerializer,
    performance,
    Uint8Array,
    ArrayBuffer,
    TextEncoder,
    TextDecoder,
    setTimeout,
    clearTimeout,
    fetch: async url => {
      const relative = String(url).replace('chrome-extension://u1/', '');
      const body = readFileSync(join(root, relative), 'utf8').replace(/^\uFEFF/, '');
      return {
        ok: true,
        status: 200,
        json: async () => JSON.parse(body),
        text: async () => body,
      };
    },
    chrome: {
      runtime: {
        getURL: path => `chrome-extension://u1/${path}`,
        getManifest: () => ({ version: '1.10.2' }),
      },
    },
  };

  vm.createContext(context);
  for (const file of CONVERTER_FILES) {
    vm.runInContext(readFileSync(join(root, file), 'utf8'), context, { filename: file });
  }
  return context;
}

async function convertFixture(context, options = {}) {
  const input = readFileSync(join(__dirname, 'fixtures/original-makerworld.3mf'));
  const output = await context.convertToU1(input, {
    debugReport: false,
    deepDebugReport: false,
    ...options,
  });
  const zip = await JSZip.loadAsync(output);
  const settings = JSON.parse(await zip.file('Metadata/project_settings.config').async('string'));
  return settings;
}

function readFixtureJson(name) {
  return JSON.parse(readFileSync(join(__dirname, 'fixtures', name), 'utf8'));
}

test('Preserve conversion stays unchanged from upstream main', async () => {
  const context = loadConverterContext();
  const settings = await convertFixture(context, { filamentPresetMode: 'preserve' });
  assert.deepEqual(settings, readFixtureJson('main-preserve-project-settings.json'));
});

test('Force Generic conversion stays unchanged from upstream main', async () => {
  const context = loadConverterContext();
  const settings = await convertFixture(context, { filamentPresetMode: 'force_generic' });
  assert.deepEqual(settings, readFixtureJson('main-force_generic-project-settings.json'));
});

test('Map to U1 system presets writes system names and keeps author tuning', async () => {
  const context = loadConverterContext();
  const settings = await convertFixture(context, { filamentPresetMode: 'map_u1_system' });
  const expected = readFixtureJson('fixed-verified-filament-settings.json');
  const source = JSON.parse(
    await (await JSZip.loadAsync(readFileSync(join(__dirname, 'fixtures/original-makerworld.3mf'))))
      .file('Metadata/project_settings.config')
      .async('string')
  );

  assert.deepEqual(settings.filament_settings_id, [
    'Snapmaker PLA Basic @U1 0.4 nozzle',
    'Snapmaker PLA Matte @U1 0.4 nozzle',
    'Generic PLA @U1 0.4 nozzle',
    'Generic PLA @U1 0.4 nozzle',
    'Generic PLA @U1 0.4 nozzle',
    'Snapmaker PLA Basic @U1 0.4 nozzle',
    'Generic PLA @U1 0.4 nozzle',
    'Snapmaker PLA Basic @U1 0.4 nozzle',
  ]);

  for (const name of settings.filament_settings_id) {
    assert.equal(context.u1SystemFilamentPresetExists(name), true);
    assert.match(name, /@U1 0\.4 nozzle$/);
  }

  assert.equal(settings.inherits_group.length, 10);
  assert.deepEqual(settings.inherits_group.slice(1, 9), settings.filament_settings_id);

  assert.deepEqual(settings.nozzle_temperature, source.nozzle_temperature);
  assert.deepEqual(settings.hot_plate_temp, source.hot_plate_temp);
  assert.deepEqual(settings.fan_min_speed, source.fan_min_speed);
  assert.deepEqual(settings.fan_max_speed, source.fan_max_speed);
  assert.deepEqual(settings.filament_max_volumetric_speed, source.filament_max_volumetric_speed);
  assert.equal(settings.nozzle_temperature.length, 8);
  assert.equal(settings.hot_plate_temp.length, 8);
  assert.equal(settings.fan_min_speed.length, 8);

  const diffs = settings.different_settings_to_system;
  assert.equal(diffs.length, 10);
  for (let slot = 1; slot <= 8; slot++) {
    const keys = String(diffs[slot] || '').split(';').filter(Boolean);
    for (const key of keys) {
      assert.equal(GCODE_KEYS.has(key), false, `slot ${slot} lists G-code key ${key}`);
      assert.equal(
        String(settings[key][slot - 1]),
        String(source[key][slot - 1]),
        `slot ${slot} override ${key} should keep the source value`
      );
    }
  }

  for (const [key, value] of Object.entries(expected)) {
    assert.deepEqual(settings[key], value, key);
  }
});

test('mapping helpers clamp U1 limits and pick nozzle-specific presets', () => {
  const context = loadConverterContext();
  const notes = [];

  assert.equal(context.u1MapClamp('nozzle_temperature', '320', notes), '300');
  assert.equal(context.u1MapClamp('hot_plate_temp', '110', notes), '100');
  assert.equal(context.u1MapClamp('filament_max_volumetric_speed', '40', notes), '32');
  assert.equal(notes.length, 3);

  assert.equal(
    context.pickU1SystemFilamentPreset('Bambu PLA Basic @BBL A1M', 'PLA', '0.2'),
    'Generic PLA @U1 0.2 nozzle'
  );
  assert.equal(
    context.pickU1SystemFilamentPreset('Bambu PLA Basic @BBL A1M', 'PLA', '0.4'),
    'Snapmaker PLA Basic @U1 0.4 nozzle'
  );
  assert.equal(
    context.pickU1SystemFilamentPreset('Bambu PLA Matte @BBL A1M', 'PLA', '0.6'),
    'Snapmaker PLA Matte @U1 0.6 nozzle'
  );
  assert.equal(
    context.pickU1SystemFilamentPreset('Generic PETG @BBL X1C', 'PETG', '0.8'),
    'Generic PETG @U1 0.8 nozzle'
  );
});

test('options page offers the opt-in U1 system preset mapping mode', () => {
  const html = readFileSync(join(root, 'options.html'), 'utf8');
  assert.match(html, /<option value="preserve">/);
  assert.match(html, /<option value="force_generic">/);
  assert.match(html, /<option value="map_u1_system">Map to U1 system presets, keep author tuning<\/option>/);
  assert.match(html, /Preserve keeps custom or vendor source presets/);
  assert.match(html, /Force Generic converts every slot/);
  assert.match(html, /Map to U1 system presets writes matching Snapmaker U1 system preset names/);
});
