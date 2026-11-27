import React, { useEffect, useState } from 'react';
import { ALL_SPECIES_IDS_WITH_ANIMATION } from '../../data/animations.ts';
import { PROP_ATLAS_REGISTRY } from '../../data/propAssets.ts';
import type {
  StudioCreationMode,
  StudioDestination,
} from '../../domain/SpriteStudioLogic.ts';
import { SOULDOLL_MAX_SHEET_ID } from '../../gfx/SoulDollSheets.ts';
import {
  getAllAssigned3DSpeciesIds,
  initDoll3DStore,
  onDoll3DRegistryChange,
} from '../../save/Doll3DStore.ts';
import { PxButton } from './PxButton.tsx';
import { PxPanel, PxPanelHeader } from './PxPanel.tsx';
import { PxTabs, type PxTabItem } from './PxTabs.tsx';
import { CreateAnimationWizard } from './sprite-studio/CreateAnimationWizard.tsx';
import { GrimoireCatalogTab } from './sprite-studio/GrimoireCatalogTab.tsx';
import { PropAssetStudioTab } from './sprite-studio/PropAssetStudioTab.tsx';
import {
  QUICK_INSPECTOR_PRESETS,
  QuickInspectorTab,
} from './sprite-studio/QuickInspectorTab.tsx';
import { Rig3DStudioTab } from './sprite-studio/Rig3DStudioTab.tsx';

export interface SpriteInspectorViewProps {
  onClose: () => void;
  initialDestination?: StudioDestination;
}

export const SpriteInspectorView: React.FC<SpriteInspectorViewProps> = ({
  onClose,
  initialDestination = 'catalog',
}) => {
  const [destination, setDestination] = useState<StudioDestination>(initialDestination);
  const [selectedSpeciesId, setSelectedSpeciesId] = useState<number>(1);
  const [selectedCreationMode, setSelectedCreationMode] =
    useState<StudioCreationMode>('physical_attack');
  const [selectedPresetId, setSelectedPresetId] = useState<string>(
    QUICK_INSPECTOR_PRESETS[0]?.id ?? 'placeholder-5x5'
  );
  const [assigned3DCount, setAssigned3DCount] = useState<number>(
    () => getAllAssigned3DSpeciesIds().length
  );

  useEffect(() => {
    void initDoll3DStore();
    return onDoll3DRegistryChange(() => {
      setAssigned3DCount(getAllAssigned3DSpeciesIds().length);
    });
  }, []);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.stopPropagation();
        onClose();
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [onClose]);

  const tabItems: PxTabItem<StudioDestination>[] = [
    { id: 'catalog', label: 'Catálogo' },
    { id: 'create', label: 'Crear' },
    { id: 'assets', label: 'Assets' },
    { id: 'inspect', label: 'Probar' },
    { id: 'rig3d', label: 'Rig 3D' },
  ];

  return (
    <PxPanel
      variant="gold"
      padding="xs"
      ornate
      className="w-full max-w-6xl h-[calc(100dvh-0.5rem)] sm:h-[min(94dvh,880px)] mx-auto flex flex-col gap-1.5 sm:gap-2 p-1.5 sm:p-3 text-porcelain overflow-hidden"
    >
      <PxPanelHeader
        title="Sprite Studio"
        ornate
        subtitle={
          <span className="hidden sm:inline">
            {`${ALL_SPECIES_IDS_WITH_ANIMATION.length} animadas · ${assigned3DCount} en 3D · ${SOULDOLL_MAX_SHEET_ID} SoulDolls · ${PROP_ATLAS_REGISTRY.length} props`}
          </span>
        }
        className="mb-0.5 sm:mb-1 shrink-0"
        right={
          <PxButton
            variant="secondary"
            size="sm"
            showSelector={false}
            aria-label="Cerrar Sprite Studio"
            onClick={onClose}
            className="px-2.5 sm:px-3"
          >
            Cerrar
          </PxButton>
        }
      />

      <PxTabs
        items={tabItems}
        value={destination}
        onChange={setDestination}
        columns={5}
        size="sm"
        className="shrink-0"
      />

      {destination === 'catalog' && (
        <GrimoireCatalogTab
          onSelectForCreate={(id, mode) => {
            setSelectedSpeciesId(id);
            setSelectedCreationMode(mode ?? 'physical_attack');
            setDestination('create');
          }}
          onSelectForRig3D={(id) => {
            setSelectedSpeciesId(id);
            setDestination('rig3d');
          }}
          onInspectAnimation={(entry) => {
            setSelectedPresetId(`anim-${entry.speciesId}-${entry.role}`);
            setDestination('inspect');
          }}
        />
      )}

      {destination === 'create' && (
        <CreateAnimationWizard
          speciesId={selectedSpeciesId}
          initialMode={selectedCreationMode}
          onOpenCatalog={() => setDestination('catalog')}
        />
      )}

      {destination === 'assets' && <PropAssetStudioTab />}

      {destination === 'inspect' && (
        <QuickInspectorTab
          selectedPresetId={selectedPresetId}
          onSelectPreset={setSelectedPresetId}
        />
      )}

      {destination === 'rig3d' && (
        <Rig3DStudioTab initialSpeciesId={selectedSpeciesId} />
      )}
    </PxPanel>
  );
};
