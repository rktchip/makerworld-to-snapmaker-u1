// Maps every filament slot onto a Snapmaker U1 system filament preset so
// Snapmaker Orca can open the project without the "Customized Preset" dialog.
//
// SnOrca's PresetBundle::validate_presets accepts a slot only when
// filament_settings_id is a system preset name (or renamed_from alias) or
// inherits_group[slot+1] names one. Preserved Bambu names fail that check.
//
// After a slot resolves to a system preset, SnOrca resets every key that is
// not listed in that slot's different_settings_to_system entry. Author
// temperatures, fans, cooling, flow and material values are therefore written
// as listed overrides. Filament G-code is never carried or listed: Bambu
// start/end G-code is unsafe on the U1, and listing a G-code key raises the
// "Modified G-code" dialog.

const U1_MAP_MAX_NOZZLE_TEMP = 300;
const U1_MAP_MAX_BED_TEMP = 100;
const U1_MAP_MAX_FLOW = 32;

const U1_MAP_NOZZLE_TEMP_KEYS = [
  'nozzle_temperature',
  'nozzle_temperature_initial_layer',
];

const U1_MAP_BED_TEMP_KEYS = [
  'hot_plate_temp',
  'hot_plate_temp_initial_layer',
  'textured_plate_temp',
  'textured_plate_temp_initial_layer',
  'cool_plate_temp',
  'cool_plate_temp_initial_layer',
  'textured_cool_plate_temp',
  'textured_cool_plate_temp_initial_layer',
  'supertack_plate_temp',
  'supertack_plate_temp_initial_layer',
  'graphic_effect_plate_temp',
  'graphic_effect_plate_temp_initial_layer',
  'eng_plate_temp',
  'eng_plate_temp_initial_layer',
];

const U1_MAP_FAN_KEYS = [
  'fan_min_speed',
  'fan_max_speed',
  'overhang_fan_speed',
  'additional_cooling_fan_speed',
  'complete_print_exhaust_fan_speed',
  'during_print_exhaust_fan_speed',
  'internal_bridge_fan_speed',
  'ironing_fan_speed',
  'support_material_interface_fan_speed',
];

const U1_MAP_COOLING_KEYS = [
  'fan_cooling_layer_time',
  'slow_down_layer_time',
  'slow_down_min_speed',
  'close_fan_the_first_x_layers',
  'full_fan_speed_layer',
  'slow_down_for_layer_cooling',
  'enable_overhang_bridge_fan',
  'overhang_fan_threshold',
  'reduce_fan_stop_start_freq',
  'dont_slow_down_outer_wall',
];

const U1_MAP_FLOW_KEYS = [
  'filament_flow_ratio',
  'filament_max_volumetric_speed',
];

const U1_MAP_MATERIAL_KEYS = [
  'filament_density',
  'filament_cost',
  'temperature_vitrification',
  'nozzle_temperature_range_low',
  'nozzle_temperature_range_high',
  'filament_shrink',
];

const U1_MAP_CARRY_KEYS = [
  ...U1_MAP_NOZZLE_TEMP_KEYS,
  ...U1_MAP_BED_TEMP_KEYS,
  ...U1_MAP_FAN_KEYS,
  ...U1_MAP_COOLING_KEYS,
  ...U1_MAP_FLOW_KEYS,
  ...U1_MAP_MATERIAL_KEYS,
];

const U1_MAP_GCODE_KEYS = new Set([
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

const U1_MAP_VARIANT_RULES = [
  [/support\s*(for)?\s*pla|pla\s*support/i, 'Generic Support For PLA'],
  [/bvoh/i, 'Generic BVOH'],
  [/pva/i, 'Generic PVA'],
  [/pla[- ]?cf/i, 'Snapmaker PLA-CF'],
  [/petg[- ]?cf/i, 'Snapmaker PETG-CF'],
  [/petg[- ]?gf/i, 'Generic PETG-GF'],
  [/paht[- ]?cf/i, 'Snapmaker PAHT-CF'],
  [/(pa|pa6|pa12|nylon)[- ]?cf/i, 'Generic PA-CF'],
  [/silk/i, 'Snapmaker PLA Silk'],
  [/matte/i, 'Snapmaker PLA Matte'],
  [/wood/i, 'Snapmaker PLA Wood'],
  [/marble/i, 'Snapmaker PLA Marble'],
  [/glow/i, 'Snapmaker PLA Glow'],
  [/translucent/i, 'Snapmaker PLA Translucent'],
  [/gradient/i, 'Snapmaker PLA Gradient'],
  [/aero|lw-pla|lightweight/i, 'Snapmaker PLA Aero'],
  [/pla\s*(high\s*speed|hs)|high\s*speed\s*pla|snapspeed/i, 'Snapmaker PLA SnapSpeed'],
  [/petg\s*hf|high\s*speed\s*petg/i, 'Snapmaker PETG HF'],
  [/petg/i, 'Snapmaker PETG'],
  [/pctg/i, 'Generic PCTG'],
  [/pla/i, 'Snapmaker PLA Basic'],
  [/\babs\b/i, 'Snapmaker ABS'],
  [/\basa\b/i, 'Snapmaker ASA'],
  [/tpu.*95|95a/i, 'Snapmaker TPU 95A HF'],
  [/tpu.*90|90a/i, 'Snapmaker TPU 90A'],
  [/tpu/i, 'Snapmaker TPU'],
  [/\bpc\b/i, 'Generic PC'],
  [/\bpa\b|nylon|pa6|pa12/i, 'Snapmaker Nylon'],
  [/hips/i, 'Generic HIPS'],
];

const U1_MAP_TYPE_FALLBACK = {
  PLA: 'Generic PLA',
  PETG: 'Generic PETG',
  ABS: 'Generic ABS',
  ASA: 'Generic ASA',
  TPU: 'Generic TPU',
  PVA: 'Generic PVA',
  PA: 'Generic PA',
  PC: 'Generic PC',
  'PLA-CF': 'Generic PLA-CF',
  'PETG-CF': 'Generic PETG-CF',
  PCTG: 'Generic PCTG',
};

function normalizeU1MapNozzle(nozzleDiameter, printerVariant) {
  const raw = String(nozzleDiameter || printerVariant || '0.4');
  const match = raw.match(/0\.[2468]/);
  return match ? match[0] : '0.4';
}

function resolveU1SystemFilamentPresetName(name) {
  if (typeof getU1SystemFilamentPreset !== 'function') return null;
  const preset = getU1SystemFilamentPreset(name);
  return preset ? preset.name : null;
}

function pickU1SystemFilamentPreset(sourceName, sourceType, nozzle) {
  const base = String(sourceName || '').replace(/-\d+$/, '');
  const generic = /generic/i.test(base);
  let matched = null;

  for (const [pattern, target] of U1_MAP_VARIANT_RULES) {
    if (pattern.test(base)) {
      matched = target;
      break;
    }
  }

  const type = String(sourceType || 'PLA').toUpperCase();
  const fallback = U1_MAP_TYPE_FALLBACK[type] || 'Generic PLA';
  const candidates = [];

  if (generic) {
    if (matched) {
      candidates.push('Generic ' + matched.replace(/^(Snapmaker|Generic) /, ''));
    }
    candidates.push(fallback, 'Generic PLA');
  } else {
    if (matched) candidates.push(matched);
    candidates.push(fallback, 'Generic PLA');
  }

  for (const candidate of candidates) {
    const nozzleName = `${candidate} @U1 ${nozzle} nozzle`;
    const resolvedNozzle = resolveU1SystemFilamentPresetName(nozzleName);
    if (resolvedNozzle) return resolvedNozzle;

    // "@U1" aliases currently point at the 0.4 mm system preset. Use them
    // only when that resolved preset actually matches the target nozzle.
    const resolvedAlias = resolveU1SystemFilamentPresetName(`${candidate} @U1`);
    if (resolvedAlias && resolvedAlias.includes(`@U1 ${nozzle} nozzle`)) {
      return resolvedAlias;
    }
  }

  return resolveU1SystemFilamentPresetName(`Generic PLA @U1 ${nozzle} nozzle`)
    || resolveU1SystemFilamentPresetName('Generic PLA @U1 0.4 nozzle');
}

function u1MapCurrentValue(value) {
  return Array.isArray(value) ? value[0] : value;
}

function u1MapSourceSlotValue(settings, key, index, count) {
  const value = settings?.[key];

  if (value === undefined || value === null) return undefined;
  if (!Array.isArray(value)) return value;
  if (!value.length) return undefined;

  // Bambu stores some filament arrays as current/default pairs.
  if (count > 0 && value.length === count * 2 && key !== 'filament_colour') {
    return u1MapCurrentValue(value[index * 2]);
  }

  if (index < value.length) return u1MapCurrentValue(value[index]);
  return u1MapCurrentValue(value[0]);
}

function u1MapClamp(key, value, notes) {
  const text = String(value);
  const numeric = parseFloat(text.replace('%', ''));

  if (!Number.isFinite(numeric)) return text;

  let limits = null;

  if (U1_MAP_NOZZLE_TEMP_KEYS.includes(key)) {
    limits = [0, U1_MAP_MAX_NOZZLE_TEMP];
  } else if (U1_MAP_BED_TEMP_KEYS.includes(key)) {
    limits = [0, U1_MAP_MAX_BED_TEMP];
  } else if (U1_MAP_FAN_KEYS.includes(key) && !text.endsWith('%')) {
    limits = [-1, 100];
  } else if (key === 'filament_max_volumetric_speed') {
    limits = [0, U1_MAP_MAX_FLOW];
  }

  if (!limits) return text;

  const clamped = Math.min(Math.max(numeric, limits[0]), limits[1]);

  if (clamped !== numeric) {
    notes.push(`${key}: ${text} clamped to ${clamped}`);
    return String(clamped);
  }

  return text;
}

function ensureU1MapArray(settings, key, length) {
  const current = Array.isArray(settings[key]) ? settings[key].slice() : [];

  while (current.length < length) current.push('');
  settings[key] = current.slice(0, length);
  return settings[key];
}

function applyU1SystemFilamentMapping(
  combined,
  origSettings,
  options = {},
  nozzleDiameter = null
) {
  const report = {
    enabled: false,
    nozzle: null,
    slots: [],
  };

  if (!combined || typeof getU1SystemFilamentPreset !== 'function') {
    return report;
  }

  const ids = Array.isArray(combined.filament_settings_id)
    ? combined.filament_settings_id
    : [];
  const slotCount = Array.isArray(combined.filament_colour)
    ? combined.filament_colour.length
    : ids.length;

  if (!slotCount) return report;

  const sourceIds = Array.isArray(origSettings?.filament_settings_id)
    ? origSettings.filament_settings_id
    : [];
  const sourceCount = Math.max(
    sourceIds.length,
    Array.isArray(origSettings?.filament_colour) ? origSettings.filament_colour.length : 0,
    Array.isArray(origSettings?.filament_type) ? origSettings.filament_type.length : 0
  );
  const nozzle = normalizeU1MapNozzle(
    nozzleDiameter,
    combined.printer_variant
  );
  const forceGeneric = options.filamentPresetMode === 'force_generic';
  const carryAuthorValues = !forceGeneric;
  const newIds = [];
  const newDiffs = [];
  const carried = {};

  report.enabled = true;
  report.nozzle = nozzle;

  for (let i = 0; i < slotCount; i++) {
    const hasSource = i < sourceCount;
    const sourceName = i < sourceIds.length
      ? String(sourceIds[i] || '')
      : String(ids[i] || '');
    const sourceType =
      u1MapSourceSlotValue(origSettings, 'filament_type', i, sourceCount) ||
      (Array.isArray(combined.filament_type) ? combined.filament_type[i] : '') ||
      'PLA';

    const target = forceGeneric || !hasSource
      ? pickU1SystemFilamentPreset(`Generic ${sourceType}`, sourceType, nozzle)
      : pickU1SystemFilamentPreset(sourceName, sourceType, nozzle);

    const preset = getU1SystemFilamentPreset(target) || {};
    const overrides = {};
    const notes = [];

    newIds.push(preset.name || target);

    if (carryAuthorValues && hasSource) {
      for (const key of U1_MAP_CARRY_KEYS) {
        if (!(key in preset)) continue;

        let value = u1MapSourceSlotValue(origSettings, key, i, sourceCount);

        if (value === undefined || value === null || value === '' || value === 'nil') {
          continue;
        }

        if (Array.isArray(value)) value = value[0];

        if (U1_MAP_BED_TEMP_KEYS.includes(key) && parseFloat(value) === 0) {
          continue;
        }

        value = u1MapClamp(key, value, notes);

        if (String(value) !== String(preset[key])) {
          overrides[key] = String(value);
        }
      }
    }

    for (const [key, value] of Object.entries(overrides)) {
      if (!carried[key]) carried[key] = Array.from({ length: slotCount }, () => null);
      carried[key][i] = value;
    }

    const diffKeys = Object.keys(overrides)
      .filter(key => !U1_MAP_GCODE_KEYS.has(key))
      .sort();

    newDiffs.push(diffKeys.join(';'));
    report.slots.push({
      slot: i + 1,
      source: sourceName,
      preset: preset.name || target,
      overrides,
      notes,
    });
  }

  combined.filament_settings_id = newIds;

  for (const key of U1_MAP_CARRY_KEYS) {
    const column = [];
    let complete = true;

    for (let i = 0; i < slotCount; i++) {
      const preset = getU1SystemFilamentPreset(newIds[i]) || {};

      if (!(key in preset)) {
        complete = false;
        break;
      }

      const override = carried[key] ? carried[key][i] : null;
      column.push(override !== null ? override : String(preset[key]));
    }

    if (complete) combined[key] = column;
  }

  combined.filament_vendor = newIds.map(id =>
    String((getU1SystemFilamentPreset(id) || {}).filament_vendor || '')
  );
  combined.filament_start_gcode = newIds.map(id =>
    String((getU1SystemFilamentPreset(id) || {}).filament_start_gcode || '')
  );
  combined.filament_end_gcode = newIds.map(id =>
    String((getU1SystemFilamentPreset(id) || {}).filament_end_gcode || '')
  );
  combined.filament_self_index = Array.from(
    { length: slotCount },
    (_, index) => String(index + 1)
  );

  for (const key of [
    'filament_adaptive_volumetric_speed',
    'filament_flush_temp',
    'filament_flush_volumetric_speed',
    'filament_pre_cooling_temperature',
    'filament_ramming_travel_time',
  ]) {
    if (!Array.isArray(combined[key])) continue;
    combined[key] = ensureU1MapArray(combined, key, slotCount).map(value =>
      value === '' || value === null || value === undefined ? '0' : value
    );
  }

  if (Array.isArray(combined.filament_ramming_volumetric_speed)) {
    combined.filament_ramming_volumetric_speed = ensureU1MapArray(
      combined,
      'filament_ramming_volumetric_speed',
      slotCount
    ).map(value =>
      value === '' || value === null || value === undefined ? '-1' : value
    );
  }

  if (Array.isArray(combined.filament_extruder_variant)) {
    combined.filament_extruder_variant = ensureU1MapArray(
      combined,
      'filament_extruder_variant',
      slotCount
    ).map(value => (value === '' ? 'Direct Drive Standard' : value));
  }

  const inheritsGroup = ensureU1MapArray(combined, 'inherits_group', slotCount + 2);
  for (let i = 0; i < slotCount; i++) {
    inheritsGroup[i + 1] = newIds[i];
  }
  combined.inherits_group = inheritsGroup.slice(0, slotCount + 2);

  const diffs = ensureU1MapArray(
    combined,
    'different_settings_to_system',
    slotCount + 2
  );
  for (let i = 0; i < slotCount; i++) {
    diffs[i + 1] = newDiffs[i];
  }
  combined.different_settings_to_system = diffs.slice(0, slotCount + 2);

  return report;
}
