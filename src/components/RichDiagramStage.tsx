import type { RichDiagramId } from '../utils/visualRouter';
import type { Language } from '../types/studio';
import {
  AirplaneLiftScene,
  CricketBatBallScene,
  ElectricCircuitScene,
  OpticsLensScene,
  TrainVsBusScene,
  TrainVsPlaneScene,
} from './richDiagrams/scenesA';
import {
  AtomBohrScene,
  HumanHeartScene,
  PendulumMotionScene,
  SolarSystemScene,
  WaterCycleScene,
} from './richDiagrams/scenesB';

interface RichDiagramStageProps {
  diagramId: RichDiagramId;
  language: Language;
  dark: boolean;
  isExpanded: boolean;
}

export function RichDiagramStage({
  diagramId,
  language,
  dark,
  isExpanded,
}: RichDiagramStageProps) {
  const scene = (() => {
    switch (diagramId) {
      case 'train_vs_plane':
        return <TrainVsPlaneScene language={language} dark={dark} />;
      case 'train_vs_bus':
        return <TrainVsBusScene language={language} dark={dark} />;
      case 'cricket_bat_ball':
        return <CricketBatBallScene language={language} dark={dark} />;
      case 'airplane_lift':
        return <AirplaneLiftScene language={language} dark={dark} />;
      case 'electric_circuit':
        return <ElectricCircuitScene language={language} dark={dark} />;
      case 'optics_lens':
        return <OpticsLensScene language={language} dark={dark} />;
      case 'solar_system':
        return <SolarSystemScene language={language} dark={dark} />;
      case 'pendulum_motion':
        return <PendulumMotionScene language={language} dark={dark} />;
      case 'human_heart':
        return <HumanHeartScene language={language} dark={dark} />;
      case 'water_cycle':
        return <WaterCycleScene language={language} dark={dark} />;
      case 'atom_bohr':
        return <AtomBohrScene language={language} dark={dark} />;
    }
  })();

  return (
    <div
      className={`relative flex w-full items-center justify-center overflow-hidden bg-[var(--board-bg)] p-2 sm:p-4 ${
        isExpanded
          ? 'min-h-[480px] sm:min-h-[580px] lg:min-h-[660px]'
          : 'min-h-[420px] sm:min-h-[520px] lg:min-h-[580px] xl:min-h-[620px]'
      }`}
    >
      <svg
        key={diagramId}
        viewBox="0 0 900 476"
        className="diagram-sketch-in h-full max-h-[560px] w-full select-none"
        role="img"
        aria-label={diagramId.replace(/_/g, ' ')}
      >
        {scene}
      </svg>
    </div>
  );
}
