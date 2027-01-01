import { saveSettings, settings } from '../app';
import { setVolume } from '../audio/context';
import { LIMITS } from '../settings';
import { slider } from './dom';

export const volumeDial = () =>
  slider('Volume', settings.volume, LIMITS.volume, '%', (v) => {
    settings.volume = v;
    setVolume(v);
    saveSettings();
  });
