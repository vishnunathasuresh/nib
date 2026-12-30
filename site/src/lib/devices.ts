import fs from 'node:fs';
import path from 'node:path';

export interface DeviceControlPoint {
  id: string;
  label: string;
  mark: string;
  x: number;
  y: number;
}

export interface DeviceRingMode {
  id: string;
  label: string;
  normalValue: string;
  normalLabel: string;
  reverseValue: string;
  reverseLabel: string;
}

export interface DeviceRing {
  centerX: number;
  centerY: number;
  centerHint?: string;
  modes: DeviceRingMode[];
}

export interface DeviceAssets {
  tabletImage: string;
  tabletWidth: number;
  tabletHeight: number;
  tabletOffsetX: number;
  tabletOffsetY: number;
  tabletSceneWidth: number;
  tabletSceneHeight: number;
  penImage?: string;
  penWidth?: number;
  penHeight?: number;
  penOffsetX?: number;
  penOffsetY?: number;
  penSceneWidth?: number;
  penSceneHeight?: number;
}

export interface DeviceCapabilities {
  pressKeys: boolean;
  touchRing: boolean;
  softKeys: boolean;
  pressureCurve: boolean;
  penButtons: boolean;
}

export interface DeviceBounds {
  x: number;
  y: number;
  width: number;
  height: number;
}

export interface DeviceOtd {
  tabletName: string;
  filterId: string;
  filterName: string;
  pluginPackage: string;
}

export interface DeviceUsb {
  vendorId: string;
  productIds: string[];
  productNames: string[];
}

export interface DeviceManifest {
  id: string;
  name: string;
  brand: string;
  model: string;
  penModel?: string;
  otd: DeviceOtd;
  usb: DeviceUsb;
  capabilities: DeviceCapabilities;
  assets: DeviceAssets;
  softZoneBounds?: DeviceBounds;
  ring?: DeviceRing;
  controls: {
    express: DeviceControlPoint[];
    pen: DeviceControlPoint[];
    soft: DeviceControlPoint[];
  };
  tabletImageUrl: string;
  penImageUrl?: string;
}

interface RawDeviceManifest {
  id: string;
  name: string;
  brand: string;
  model: string;
  penModel?: string;
  otd: DeviceOtd;
  usb: DeviceUsb;
  capabilities: DeviceCapabilities;
  assets: DeviceAssets;
  softZoneBounds?: DeviceBounds;
  ring?: DeviceRing;
  controls: {
    express: DeviceControlPoint[];
    pen: DeviceControlPoint[];
    soft: DeviceControlPoint[];
  };
}

function resolveRepoPaths(): { devicesDir: string; publicDevicesDir: string } {
  const cwd = process.cwd();
  const parentDevices = path.resolve(cwd, '../devices');
  if (fs.existsSync(parentDevices)) {
    return {
      devicesDir: parentDevices,
      publicDevicesDir: path.resolve(cwd, 'public/images/devices'),
    };
  }

  const localDevices = path.resolve(cwd, 'devices');
  return {
    devicesDir: localDevices,
    publicDevicesDir: path.resolve(cwd, 'site/public/images/devices'),
  };
}

function safeResolveWithin(baseDir: string, relativeAssetPath: string): string | null {
  const resolvedBase = path.resolve(baseDir);
  const resolvedTarget = path.resolve(resolvedBase, relativeAssetPath);
  if (resolvedTarget === resolvedBase || !resolvedTarget.startsWith(resolvedBase + path.sep)) {
    return null;
  }
  return resolvedTarget;
}

function syncAssetIfNeeded(
  deviceDir: string,
  deviceId: string,
  publicDevicesDir: string,
  relativeAssetPath: string,
  fallbackFilename: string,
): string | undefined {
  const srcPath = safeResolveWithin(deviceDir, relativeAssetPath);
  if (!srcPath || !fs.existsSync(srcPath)) {
    return undefined;
  }

  const filename = path.basename(srcPath) || fallbackFilename;
  const targetDir = path.join(publicDevicesDir, deviceId);
  const dstPath = path.join(targetDir, filename);

  fs.mkdirSync(targetDir, { recursive: true });

  const srcStat = fs.statSync(srcPath);
  let shouldCopy = true;
  if (fs.existsSync(dstPath)) {
    const dstStat = fs.statSync(dstPath);
    shouldCopy = srcStat.mtimeMs > dstStat.mtimeMs || srcStat.size !== dstStat.size;
  }

  if (shouldCopy) {
    fs.copyFileSync(srcPath, dstPath);
  }

  return `/images/devices/${deviceId}/${filename}`;
}

function loadDevices(): DeviceManifest[] {
  const { devicesDir, publicDevicesDir } = resolveRepoPaths();
  if (!fs.existsSync(devicesDir)) {
    return [];
  }

  const entries = fs.readdirSync(devicesDir, { withFileTypes: true });
  const loaded: DeviceManifest[] = [];

  for (const entry of entries) {
    if (!entry.isDirectory()) continue;

    const deviceDir = path.join(devicesDir, entry.name);
    const manifestPath = path.join(deviceDir, 'device.json');
    if (!fs.existsSync(manifestPath)) continue;

    const raw = JSON.parse(fs.readFileSync(manifestPath, 'utf-8')) as RawDeviceManifest;
    if (!raw.id || !raw.name || !raw.assets?.tabletImage) continue;

    const tabletImageUrl =
      syncAssetIfNeeded(deviceDir, raw.id, publicDevicesDir, raw.assets.tabletImage, 'tablet.png') ??
      `/images/devices/${raw.id}/tablet.png`;

    const penImageUrl = raw.assets.penImage
      ? syncAssetIfNeeded(deviceDir, raw.id, publicDevicesDir, raw.assets.penImage, 'pen.png')
      : undefined;

    loaded.push({
      id: raw.id,
      name: raw.name,
      brand: raw.brand,
      model: raw.model,
      penModel: raw.penModel,
      otd: raw.otd,
      usb: raw.usb,
      capabilities: raw.capabilities,
      assets: raw.assets,
      softZoneBounds: raw.softZoneBounds,
      ring: raw.ring,
      controls: {
        express: raw.controls?.express ?? [],
        pen: raw.controls?.pen ?? [],
        soft: raw.controls?.soft ?? [],
      },
      tabletImageUrl,
      penImageUrl,
    });
  }

  loaded.sort((a, b) => a.id.localeCompare(b.id));
  return loaded;
}

const SUPPORTED_DEVICES: DeviceManifest[] = loadDevices();

export function getSupportedDevices(): DeviceManifest[] {
  return [...SUPPORTED_DEVICES];
}

export function getPrimaryDevice(): DeviceManifest {
  const preferred = SUPPORTED_DEVICES.find((d) => d.id === 'huion-hs610');
  if (preferred) return preferred;
  if (SUPPORTED_DEVICES.length > 0) return SUPPORTED_DEVICES[0];
  throw new Error('No integrated device manifests found in devices/*/device.json');
}
