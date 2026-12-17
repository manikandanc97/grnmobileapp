import React from 'react';
import {
  MasonIllustration,
  MaleHelperIllustration,
  FemaleHelperIllustration,
  PainterIllustration,
  ElectricianIllustration,
  PlumberIllustration,
  CarpenterIllustration,
  BarBenderIllustration,
  WelderIllustration,
  TileWorkerIllustration,
  OtherLabourIllustration,
  type IllustrationProps,
} from './illustrations';

const ILLUSTRATION_MAP: Record<string, React.ComponentType<IllustrationProps>> = {
  mason: MasonIllustration,
  masons: MasonIllustration,
  mason_men: MasonIllustration,
  men_helper: MaleHelperIllustration,
  male_helper: MaleHelperIllustration,
  helper: MaleHelperIllustration,
  women_helper: FemaleHelperIllustration,
  female_helper: FemaleHelperIllustration,
  painter: PainterIllustration,
  painters: PainterIllustration,
  painter_helper: PainterIllustration,
  electrician: ElectricianIllustration,
  electrical: ElectricianIllustration,
  plumber: PlumberIllustration,
  plumbing: PlumberIllustration,
  carpenter: CarpenterIllustration,
  carpenters: CarpenterIllustration,
  bar_bender: BarBenderIllustration,
  steel_worker: BarBenderIllustration,
  welder: WelderIllustration,
  flooring: TileWorkerIllustration,
  tile_worker: TileWorkerIllustration,
  tile_flooring: TileWorkerIllustration,
  other: OtherLabourIllustration,
  others: OtherLabourIllustration,
};

interface LabourIllustrationProps {
  categoryKey: string;
  size?: number;
}

export function normalizeLabourCategoryKey(categoryKey: string): string {
  return String(categoryKey || '')
    .trim()
    .toLowerCase()
    .replace(/[\s/-]+/g, '_');
}

export function LabourIllustration({ categoryKey, size = 60 }: LabourIllustrationProps) {
  const normalized = normalizeLabourCategoryKey(categoryKey);
  const Component = ILLUSTRATION_MAP[normalized] || OtherLabourIllustration;
  return <Component size={size} />;
}
