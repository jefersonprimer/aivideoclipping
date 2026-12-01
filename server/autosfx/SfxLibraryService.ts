import { execFile } from 'child_process';
import fs from 'fs';
import path from 'path';
import { promisify } from 'util';
import { storage } from '../storage.ts';
import type { SfxCategory, SfxLibraryItem } from '../types.ts';

const execFileAsync = promisify(execFile);
const FFMPEG_PATH = process.env.FFMPEG_PATH || '/usr/bin/ffmpeg';
const FFPROBE_PATH = process.env.FFPROBE_PATH || '/usr/bin/ffprobe';

export const SFX_CATEGORIES: SfxCategory[] = [
  'comedy',
  'transitions',
  'impact',
  'suspense',
  'gaming',
  'ambient',
];

const SUPPORTED_SFX_EXTS = new Set(['.wav', '.mp3']);
const LICENSE_BUILTIN = 'CC0-1.0 · Domínio Público (Sintético Procedural)';

interface BuiltinSfxSpec {
  id: string;
  name: string;
  category: SfxCategory;
  subType: string;
  filename: string;
  tags: string[];
  durationSec: number;
  defaultVolume: number;
  energy: 'low' | 'medium' | 'high';
  lavfiExpr: string;
  afChain: string;
}

const BUILTIN_SFX_SPECS: BuiltinSfxSpec[] = [
  // Comedy / Memes
  {
    id: 'comedy-vine-boom',
    name: 'Vine Boom',
    category: 'comedy',
    subType: 'vine_boom',
    filename: 'vine-boom.wav',
    tags: ['meme', 'humor', 'boom', 'reacao', 'choque', 'reviravolta'],
    durationSec: 1.35,
    defaultVolume: 0.72,
    energy: 'high',
    lavfiExpr:
      "aevalsrc='0.78*sin(2*PI*(92*exp(-2.8*t)+34)*t)*exp(-2.4*t)+0.28*sin(2*PI*145*t)*exp(-14*t)':d=1.35:s=44100",
    afChain: 'lowpass=f=240,afade=t=in:st=0:d=0.008,afade=t=out:st=0.85:d=0.5,aformat=channel_layouts=stereo',
  },
  {
    id: 'comedy-bruh',
    name: 'Bruh Drop',
    category: 'comedy',
    subType: 'bruh',
    filename: 'bruh-drop.wav',
    tags: ['meme', 'bruh', 'seco', 'decepcao', 'humor'],
    durationSec: 0.75,
    defaultVolume: 0.68,
    energy: 'medium',
    lavfiExpr:
      "aevalsrc='0.52*sin(2*PI*(155-48*t)*t)*exp(-3.4*t)+0.26*sin(2*PI*(310-80*t)*t)*exp(-4.5*t)':d=0.75:s=44100",
    afChain: 'bandpass=f=240:width_type=h:w=220,afade=t=in:st=0:d=0.015,afade=t=out:st=0.45:d=0.3,aformat=channel_layouts=stereo',
  },
  {
    id: 'comedy-risada',
    name: 'Risada Leve Pop',
    category: 'comedy',
    subType: 'laugh',
    filename: 'comedy-risada.wav',
    tags: ['risada', 'humor', 'engracado', 'comedia', 'piada'],
    durationSec: 0.9,
    defaultVolume: 0.56,
    energy: 'medium',
    lavfiExpr:
      "aevalsrc='(sin(2*PI*520*t)+0.5*sin(2*PI*780*t))*max(0,sin(2*PI*7.5*t))*exp(-2.2*t)*0.42':d=0.9:s=44100",
    afChain: 'highpass=f=240,afade=t=in:st=0:d=0.02,afade=t=out:st=0.6:d=0.3,aformat=channel_layouts=stereo',
  },
  {
    id: 'comedy-surpresa',
    name: 'Surpresa Ding',
    category: 'comedy',
    subType: 'surprise',
    filename: 'surpresa-ding.wav',
    tags: ['surpresa', 'espanto', 'reacao', 'uau', 'descoberta'],
    durationSec: 0.85,
    defaultVolume: 0.62,
    energy: 'medium',
    lavfiExpr:
      "aevalsrc='0.48*sin(2*PI*(620+420*min(1,t*4))*t)*exp(-3.8*t)+0.24*sin(2*PI*1320*t)*exp(-5.2*t)':d=0.85:s=44100",
    afChain: 'highpass=f=300,afade=t=in:st=0:d=0.01,afade=t=out:st=0.5:d=0.35,aformat=channel_layouts=stereo',
  },
  {
    id: 'comedy-confusao',
    name: 'Confusão Boing',
    category: 'comedy',
    subType: 'confusion',
    filename: 'confusao-boing.wav',
    tags: ['confusao', 'duvida', 'bugado', 'pergunta', 'boing'],
    durationSec: 0.8,
    defaultVolume: 0.6,
    energy: 'medium',
    lavfiExpr:
      "aevalsrc='0.48*sin(2*PI*(270+170*t+65*sin(2*PI*14*t))*t)*exp(-2.9*t)':d=0.8:s=44100",
    afChain: 'bandpass=f=480:width_type=h:w=420,afade=t=in:st=0:d=0.01,afade=t=out:st=0.52:d=0.28,aformat=channel_layouts=stereo',
  },
  {
    id: 'comedy-falha',
    name: 'Falha Descendente',
    category: 'comedy',
    subType: 'failure',
    filename: 'falha-descendente.wav',
    tags: ['falha', 'erro', 'fail', 'derrota', 'deu ruim'],
    durationSec: 1.05,
    defaultVolume: 0.62,
    energy: 'medium',
    lavfiExpr:
      "aevalsrc='0.42*sin(2*PI*(390-190*t+14*sin(2*PI*9*t))*t)*exp(-1.9*t)+0.22*sin(2*PI*(195-95*t)*t)*exp(-2.1*t)':d=1.05:s=44100",
    afChain: 'lowpass=f=1200,afade=t=in:st=0:d=0.02,afade=t=out:st=0.72:d=0.33,aformat=channel_layouts=stereo',
  },
  {
    id: 'comedy-comico-pop',
    name: 'Pop Cômico Bolha',
    category: 'comedy',
    subType: 'comic_pop',
    filename: 'comico-pop.wav',
    tags: ['comico', 'meme', 'pop', 'engracado', 'bolha'],
    durationSec: 0.35,
    defaultVolume: 0.65,
    energy: 'medium',
    lavfiExpr:
      "aevalsrc='0.65*sin(2*PI*(340+900*min(1,t*7))*t)*exp(-14*t)':d=0.35:s=44100",
    afChain: 'afade=t=in:st=0:d=0.005,afade=t=out:st=0.18:d=0.17,aformat=channel_layouts=stereo',
  },

  // Transitions
  {
    id: 'transitions-whoosh',
    name: 'Whoosh Suave',
    category: 'transitions',
    subType: 'whoosh',
    filename: 'whoosh-suave.wav',
    tags: ['whoosh', 'transicao', 'corte', 'movimento', 'ar'],
    durationSec: 0.65,
    defaultVolume: 0.56,
    energy: 'medium',
    lavfiExpr: 'anoisesrc=color=pink:amplitude=0.75:d=0.65:r=44100',
    afChain: 'bandpass=f=850:width_type=h:w=900,afade=t=in:st=0:d=0.22,afade=t=out:st=0.32:d=0.33,aformat=channel_layouts=stereo',
  },
  {
    id: 'transitions-swipe',
    name: 'Swipe Rápido',
    category: 'transitions',
    subType: 'swipe',
    filename: 'swipe-rapido.wav',
    tags: ['swipe', 'transicao', 'deslize', 'grafico', 'texto'],
    durationSec: 0.42,
    defaultVolume: 0.58,
    energy: 'medium',
    lavfiExpr: 'anoisesrc=color=white:amplitude=0.6:d=0.42:r=44100',
    afChain: 'highpass=f=900,bandpass=f=2200:width_type=h:w=1500,afade=t=in:st=0:d=0.08,afade=t=out:st=0.18:d=0.24,aformat=channel_layouts=stereo',
  },
  {
    id: 'transitions-pop',
    name: 'Pop UI Limpo',
    category: 'transitions',
    subType: 'pop',
    filename: 'pop-limpo.wav',
    tags: ['pop', 'destaque', 'numero', 'legenda', 'icone'],
    durationSec: 0.28,
    defaultVolume: 0.6,
    energy: 'low',
    lavfiExpr:
      "aevalsrc='0.58*sin(2*PI*(440+760*t)*t)*exp(-16*t)+0.22*sin(2*PI*1280*t)*exp(-24*t)':d=0.28:s=44100",
    afChain: 'afade=t=in:st=0:d=0.004,afade=t=out:st=0.14:d=0.14,aformat=channel_layouts=stereo',
  },
  {
    id: 'transitions-zoom',
    name: 'Zoom In Sweep',
    category: 'transitions',
    subType: 'zoom',
    filename: 'zoom-sweep.wav',
    tags: ['zoom', 'foco', 'aproximacao', 'destaque'],
    durationSec: 0.55,
    defaultVolume: 0.55,
    energy: 'medium',
    lavfiExpr:
      "aevalsrc='0.34*sin(2*PI*(160+480*t*t)*t)*sin(PI*t/0.55)':d=0.55:s=44100",
    afChain: 'bandpass=f=680:width_type=h:w=700,afade=t=in:st=0:d=0.1,afade=t=out:st=0.35:d=0.2,aformat=channel_layouts=stereo',
  },
  {
    id: 'transitions-rapida',
    name: 'Whip Transição Rápida',
    category: 'transitions',
    subType: 'fast_transition',
    filename: 'whip-rapido.wav',
    tags: ['transicao', 'corte rapido', 'whip', 'cena'],
    durationSec: 0.36,
    defaultVolume: 0.6,
    energy: 'high',
    lavfiExpr:
      "aevalsrc='0.42*sin(2*PI*(240+950*t)*t)*exp(-8*t)+0.25*sin(2*PI*110*t)*exp(-14*t)':d=0.36:s=44100",
    afChain: 'afade=t=in:st=0:d=0.02,afade=t=out:st=0.18:d=0.18,aformat=channel_layouts=stereo',
  },

  // Impact
  {
    id: 'impact-batida',
    name: 'Batida Punch',
    category: 'impact',
    subType: 'beat',
    filename: 'batida-punch.wav',
    tags: ['batida', 'impacto', 'punch', 'enfase'],
    durationSec: 0.5,
    defaultVolume: 0.72,
    energy: 'high',
    lavfiExpr:
      "aevalsrc='0.80*sin(2*PI*(140*exp(-12*t)+52)*t)*exp(-6.5*t)':d=0.5:s=44100",
    afChain: 'lowpass=f=360,afade=t=in:st=0:d=0.005,afade=t=out:st=0.28:d=0.22,aformat=channel_layouts=stereo',
  },
  {
    id: 'impact-pancada',
    name: 'Pancada Seca',
    category: 'impact',
    subType: 'hit',
    filename: 'pancada-seca.wav',
    tags: ['pancada', 'hit', 'choque', 'corte'],
    durationSec: 0.45,
    defaultVolume: 0.7,
    energy: 'high',
    lavfiExpr:
      "aevalsrc='0.65*sin(2*PI*(220*exp(-16*t)+68)*t)*exp(-8*t)+0.35*sin(2*PI*720*t)*exp(-35*t)':d=0.45:s=44100",
    afChain: 'lowpass=f=1400,afade=t=in:st=0:d=0.004,afade=t=out:st=0.22:d=0.23,aformat=channel_layouts=stereo',
  },
  {
    id: 'impact-queda',
    name: 'Queda Thud',
    category: 'impact',
    subType: 'fall',
    filename: 'queda-thud.wav',
    tags: ['queda', 'cair', 'tombo', 'thud'],
    durationSec: 0.85,
    defaultVolume: 0.68,
    energy: 'high',
    lavfiExpr:
      "aevalsrc='0.72*sin(2*PI*(185-135*min(1,t*2.4))*t)*exp(-3.6*t)':d=0.85:s=44100",
    afChain: 'lowpass=f=380,afade=t=in:st=0:d=0.008,afade=t=out:st=0.55:d=0.3,aformat=channel_layouts=stereo',
  },
  {
    id: 'impact-explosao',
    name: 'Explosão Sub Boom',
    category: 'impact',
    subType: 'explosion',
    filename: 'explosao-boom.wav',
    tags: ['explosao', 'boom', 'impacto forte', 'caos'],
    durationSec: 1.25,
    defaultVolume: 0.66,
    energy: 'high',
    lavfiExpr:
      "aevalsrc='0.75*sin(2*PI*(95*exp(-3.5*t)+36)*t)*exp(-2.8*t)+0.32*(sin(2*PI*63*t)+sin(2*PI*109*t))*exp(-4.2*t)':d=1.25:s=44100",
    afChain: 'lowpass=f=600,afade=t=in:st=0:d=0.008,afade=t=out:st=0.75:d=0.5,aformat=channel_layouts=stereo',
  },
  {
    id: 'impact-grave',
    name: 'Impacto Grave Cinema',
    category: 'impact',
    subType: 'deep_impact',
    filename: 'impacto-grave.wav',
    tags: ['impacto grave', 'cinema', 'epico', 'revelacao'],
    durationSec: 1.4,
    defaultVolume: 0.7,
    energy: 'high',
    lavfiExpr:
      "aevalsrc='0.82*sin(2*PI*(78*exp(-1.8*t)+32)*t)*exp(-2.1*t)+0.2*sin(2*PI*180*t)*exp(-8*t)':d=1.4:s=44100",
    afChain: 'lowpass=f=320,afade=t=in:st=0:d=0.01,afade=t=out:st=0.85:d=0.55,aformat=channel_layouts=stereo',
  },

  // Suspense
  {
    id: 'suspense-tensao',
    name: 'Tensão Sombria',
    category: 'suspense',
    subType: 'tension',
    filename: 'tensao-sombria.wav',
    tags: ['tensao', 'suspense', 'medo', 'pausa'],
    durationSec: 1.8,
    defaultVolume: 0.45,
    energy: 'low',
    lavfiExpr:
      "aevalsrc='0.34*sin(2*PI*98*t)+0.30*sin(2*PI*103.5*t)+0.22*sin(2*PI*147*t)':d=1.8:s=44100",
    afChain: 'lowpass=f=520,afade=t=in:st=0:d=0.45,afade=t=out:st=1.2:d=0.6,aformat=channel_layouts=stereo',
  },
  {
    id: 'suspense-riser',
    name: 'Riser Crescente',
    category: 'suspense',
    subType: 'riser',
    filename: 'riser-crescente.wav',
    tags: ['riser', 'suspense', 'subida', 'climax'],
    durationSec: 1.5,
    defaultVolume: 0.5,
    energy: 'medium',
    lavfiExpr:
      "aevalsrc='0.44*sin(2*PI*(120+440*t*t/2.25)*t)*(t/1.5)':d=1.5:s=44100",
    afChain: 'bandpass=f=620:width_type=h:w=850,afade=t=in:st=0:d=0.3,afade=t=out:st=1.25:d=0.25,aformat=channel_layouts=stereo',
  },
  {
    id: 'suspense-stinger',
    name: 'Stinger Dramático',
    category: 'suspense',
    subType: 'stinger',
    filename: 'stinger-dramatico.wav',
    tags: ['stinger', 'choque', 'drama', 'reviravolta'],
    durationSec: 1.15,
    defaultVolume: 0.58,
    energy: 'high',
    lavfiExpr:
      "aevalsrc='(0.45*sin(2*PI*220*t)+0.35*sin(2*PI*261.6*t)+0.30*sin(2*PI*311.1*t))*exp(-3.1*t)':d=1.15:s=44100",
    afChain: 'lowpass=f=1600,afade=t=in:st=0:d=0.015,afade=t=out:st=0.75:d=0.4,aformat=channel_layouts=stereo',
  },
  {
    id: 'suspense-batimento',
    name: 'Batimento Cardíaco',
    category: 'suspense',
    subType: 'heartbeat',
    filename: 'batimento-cardiaco.wav',
    tags: ['batimento', 'coracao', 'suspense', 'nervoso'],
    durationSec: 1.2,
    defaultVolume: 0.62,
    energy: 'low',
    lavfiExpr:
      "aevalsrc='0.78*sin(2*PI*56*t)*exp(-18*t)+0.62*sin(2*PI*50*max(0,t-0.28))*exp(-18*max(0,t-0.28))*gte(t,0.28)':d=1.2:s=44100",
    afChain: 'lowpass=f=180,afade=t=in:st=0:d=0.008,afade=t=out:st=0.8:d=0.4,aformat=channel_layouts=stereo',
  },
  {
    id: 'suspense-misterioso',
    name: 'Misterioso Sino',
    category: 'suspense',
    subType: 'mystery',
    filename: 'misterioso-sino.wav',
    tags: ['misterio', 'segredo', 'suspense', 'curiosidade'],
    durationSec: 1.4,
    defaultVolume: 0.48,
    energy: 'low',
    lavfiExpr:
      "aevalsrc='(0.38*sin(2*PI*587*t)+0.28*sin(2*PI*880*t)+0.18*sin(2*PI*622*t))*exp(-2.4*t)':d=1.4:s=44100",
    afChain: 'lowpass=f=2200,afade=t=in:st=0:d=0.04,afade=t=out:st=0.9:d=0.5,aformat=channel_layouts=stereo',
  },

  // Gaming
  {
    id: 'gaming-tiro',
    name: 'Tiro Laser Gamer',
    category: 'gaming',
    subType: 'shot',
    filename: 'tiro-laser.wav',
    tags: ['tiro', 'gaming', 'fps', 'acao', 'laser'],
    durationSec: 0.35,
    defaultVolume: 0.6,
    energy: 'high',
    lavfiExpr:
      "aevalsrc='0.58*sin(2*PI*(1450*exp(-12*t)+140)*t)*exp(-10*t)':d=0.35:s=44100",
    afChain: 'afade=t=in:st=0:d=0.004,afade=t=out:st=0.18:d=0.17,aformat=channel_layouts=stereo',
  },
  {
    id: 'gaming-explosao',
    name: 'Explosão Arcade',
    category: 'gaming',
    subType: 'gaming_explosion',
    filename: 'explosao-arcade.wav',
    tags: ['explosao', 'gaming', 'dano', 'clutch'],
    durationSec: 0.9,
    defaultVolume: 0.62,
    energy: 'high',
    lavfiExpr: 'anoisesrc=color=brown:amplitude=0.85:d=0.9:r=44100',
    afChain: 'lowpass=f=750,afade=t=in:st=0:d=0.01,afade=t=out:st=0.4:d=0.5,aformat=channel_layouts=stereo',
  },
  {
    id: 'gaming-colisao',
    name: 'Colisão Metálica',
    category: 'gaming',
    subType: 'collision',
    filename: 'colisao-metalica.wav',
    tags: ['colisao', 'batida', 'gaming', 'escudo'],
    durationSec: 0.5,
    defaultVolume: 0.6,
    energy: 'high',
    lavfiExpr:
      "aevalsrc='0.48*sin(2*PI*(420*t+1.4*sin(2*PI*295*t)))*exp(-9*t)':d=0.5:s=44100",
    afChain: 'bandpass=f=900:width_type=h:w=1200,afade=t=in:st=0:d=0.004,afade=t=out:st=0.25:d=0.25,aformat=channel_layouts=stereo',
  },
  {
    id: 'gaming-alerta',
    name: 'Alerta HUD Ping',
    category: 'gaming',
    subType: 'alert',
    filename: 'alerta-ping.wav',
    tags: ['alerta', 'aviso', 'perigo', 'gaming', 'hud'],
    durationSec: 0.55,
    defaultVolume: 0.55,
    energy: 'medium',
    lavfiExpr:
      "aevalsrc='0.44*sin(2*PI*880*t)*(lt(t,0.18)+gte(t,0.24)*0.9)*exp(-6*mod(t,0.24))':d=0.55:s=44100",
    afChain: 'afade=t=in:st=0:d=0.006,afade=t=out:st=0.38:d=0.17,aformat=channel_layouts=stereo',
  },
  {
    id: 'gaming-vitoria',
    name: 'Vitória Level Up',
    category: 'gaming',
    subType: 'victory',
    filename: 'vitoria-levelup.wav',
    tags: ['vitoria', 'level up', 'sucesso', 'gaming', 'conquista'],
    durationSec: 0.95,
    defaultVolume: 0.55,
    energy: 'high',
    lavfiExpr:
      "aevalsrc='0.45*sin(2*PI*(523.25*lt(t,0.18)+659.25*between(t,0.18,0.359)+783.99*between(t,0.36,0.539)+1046.5*gte(t,0.54))*t)*exp(-2.8*max(0,t-0.45))':d=0.95:s=44100",
    afChain: 'lowpass=f=2800,afade=t=in:st=0:d=0.01,afade=t=out:st=0.65:d=0.3,aformat=channel_layouts=stereo',
  },
  {
    id: 'gaming-derrota',
    name: 'Derrota Game Over',
    category: 'gaming',
    subType: 'defeat',
    filename: 'derrota-gameover.wav',
    tags: ['derrota', 'game over', 'perdeu', 'gaming'],
    durationSec: 0.95,
    defaultVolume: 0.56,
    energy: 'medium',
    lavfiExpr:
      "aevalsrc='0.45*sin(2*PI*(392*lt(t,0.28)+349*between(t,0.28,0.559)+277*gte(t,0.56))*t)*exp(-2.1*t)':d=0.95:s=44100",
    afChain: 'lowpass=f=1400,afade=t=in:st=0:d=0.015,afade=t=out:st=0.65:d=0.3,aformat=channel_layouts=stereo',
  },

  // Ambient
  {
    id: 'ambient-vento',
    name: 'Vento Sutil',
    category: 'ambient',
    subType: 'wind',
    filename: 'vento-sutil.wav',
    tags: ['vento', 'ambiente', 'pausa', 'atmosfera'],
    durationSec: 2.0,
    defaultVolume: 0.34,
    energy: 'low',
    lavfiExpr: 'anoisesrc=color=pink:amplitude=0.45:d=2.0:r=44100',
    afChain: 'bandpass=f=420:width_type=h:w=420,afade=t=in:st=0:d=0.55,afade=t=out:st=1.25:d=0.75,aformat=channel_layouts=stereo',
  },
  {
    id: 'ambient-chuva',
    name: 'Chuva Leve',
    category: 'ambient',
    subType: 'rain',
    filename: 'chuva-leve.wav',
    tags: ['chuva', 'ambiente', 'calmo', 'textura'],
    durationSec: 2.0,
    defaultVolume: 0.3,
    energy: 'low',
    lavfiExpr: 'anoisesrc=color=white:amplitude=0.35:d=2.0:r=44100',
    afChain: 'highpass=f=1200,lowpass=f=4200,afade=t=in:st=0:d=0.5,afade=t=out:st=1.3:d=0.7,aformat=channel_layouts=stereo',
  },
  {
    id: 'ambient-urbano',
    name: 'Urbano Atmosférico',
    category: 'ambient',
    subType: 'urban',
    filename: 'urbano-sutil.wav',
    tags: ['urbano', 'cidade', 'fundo', 'ambiente'],
    durationSec: 2.0,
    defaultVolume: 0.3,
    energy: 'low',
    lavfiExpr: 'anoisesrc=color=brown:amplitude=0.5:d=2.0:r=44100',
    afChain: 'bandpass=f=240:width_type=h:w=280,afade=t=in:st=0:d=0.5,afade=t=out:st=1.3:d=0.7,aformat=channel_layouts=stereo',
  },
  {
    id: 'ambient-fundo',
    name: 'Fundo Pad Suave',
    category: 'ambient',
    subType: 'pad',
    filename: 'fundo-pad.wav',
    tags: ['fundo', 'pad', 'pausa', 'emocao', 'suave'],
    durationSec: 2.0,
    defaultVolume: 0.34,
    energy: 'low',
    lavfiExpr:
      "aevalsrc='0.28*sin(2*PI*196*t)+0.22*sin(2*PI*293.66*t)+0.14*sin(2*PI*392*t)':d=2.0:s=44100",
    afChain: 'lowpass=f=900,afade=t=in:st=0:d=0.6,afade=t=out:st=1.2:d=0.8,aformat=channel_layouts=stereo',
  },
];

interface CustomSfxMetadataEntry {
  name?: string;
  subType?: string;
  tags?: string[];
  defaultVolume?: number;
  energy?: 'low' | 'medium' | 'high';
  license?: string;
}

interface DurationCacheEntry {
  size: number;
  mtimeMs: number;
  durationSec: number;
}

let ensurePromise: Promise<void> | null = null;
const durationCache = new Map<string, DurationCacheEntry>();

function isValidCategory(category: string): category is SfxCategory {
  return (SFX_CATEGORIES as string[]).includes(category);
}

export function sanitizeSfxCategory(raw?: string): SfxCategory {
  if (raw && isValidCategory(raw)) return raw;
  return 'transitions';
}

export function sanitizeSfxFilename(raw: string): string {
  const base = path.basename(raw).replace(/[^a-zA-Z0-9._-]/g, '-');
  return base || `custom-${Date.now().toString(36)}.wav`;
}

async function probeAudioDuration(filePath: string): Promise<number> {
  try {
    const stat = await fs.promises.stat(filePath);
    const cached = durationCache.get(filePath);
    if (cached && cached.size === stat.size && Math.abs(cached.mtimeMs - stat.mtimeMs) < 10) {
      return cached.durationSec;
    }
    const { stdout } = await execFileAsync(
      FFPROBE_PATH,
      [
        '-v',
        'error',
        '-show_entries',
        'format=duration',
        '-of',
        'default=noprint_wrappers=1:nokey=1',
        filePath,
      ],
      { maxBuffer: 1024 * 1024 }
    );
    const parsed = Number.parseFloat(stdout.trim());
    const durationSec = Number.isFinite(parsed) && parsed > 0.05 ? Number(parsed.toFixed(2)) : 0.8;
    durationCache.set(filePath, {
      size: stat.size,
      mtimeMs: stat.mtimeMs,
      durationSec,
    });
    return durationSec;
  } catch {
    return 0.8;
  }
}

async function generateBuiltinSfxFile(spec: BuiltinSfxSpec, targetPath: string): Promise<void> {
  await fs.promises.mkdir(path.dirname(targetPath), { recursive: true });
  const tmpPath = `${targetPath}.tmp-${process.pid}.wav`;
  try {
    await execFileAsync(
      FFMPEG_PATH,
      [
        '-y',
        '-f',
        'lavfi',
        '-i',
        spec.lavfiExpr,
        '-af',
        spec.afChain,
        '-ar',
        '44100',
        '-ac',
        '2',
        '-c:a',
        'pcm_s16le',
        tmpPath,
      ],
      { maxBuffer: 8 * 1024 * 1024 }
    );
    await fs.promises.rename(tmpPath, targetPath);
  } finally {
    await fs.promises.unlink(tmpPath).catch(() => undefined);
  }
}

export async function ensureBuiltinSfxLibrary(): Promise<void> {
  if (ensurePromise) return ensurePromise;
  ensurePromise = (async () => {
    const libRoot = storage.resolveSafePath('sfx_library');
    await fs.promises.mkdir(libRoot, { recursive: true });
    for (const category of SFX_CATEGORIES) {
      await fs.promises.mkdir(path.join(libRoot, category), { recursive: true });
    }

    for (const spec of BUILTIN_SFX_SPECS) {
      const rel = path.join('sfx_library', spec.category, spec.filename);
      const targetPath = storage.resolveSafePath(rel);
      if (fs.existsSync(targetPath) && fs.statSync(targetPath).size > 256) {
        continue;
      }
      await generateBuiltinSfxFile(spec, targetPath);
    }

    // Write README / metadata index hint if absent so users know they can drop WAV/MP3 files directly
    const manifestHintPath = path.join(libRoot, 'README-SFX.txt');
    if (!fs.existsSync(manifestHintPath)) {
      await fs.promises.writeFile(
        manifestHintPath,
        [
          'Biblioteca local Auto SFX',
          'Pastas suportadas: comedy, transitions, impact, suspense, gaming, ambient',
          'Você pode adicionar arquivos .wav ou .mp3 diretamente em qualquer pasta e opcionalmente criar metadata.json.',
        ].join('\n'),
        'utf-8'
      );
    }
  })().catch((err) => {
    ensurePromise = null;
    throw err;
  });
  return ensurePromise;
}

async function readMetadataOverrides(dirPath: string): Promise<Record<string, CustomSfxMetadataEntry>> {
  const metaPath = path.join(dirPath, 'metadata.json');
  if (!fs.existsSync(metaPath)) return {};
  try {
    const raw = await fs.promises.readFile(metaPath, 'utf-8');
    const parsed = JSON.parse(raw) as unknown;
    if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) return {};
    return parsed as Record<string, CustomSfxMetadataEntry>;
  } catch {
    return {};
  }
}

function prettifyFilename(filename: string): string {
  const base = path.basename(filename, path.extname(filename));
  return base
    .replace(/[-_]+/g, ' ')
    .replace(/\b\w/g, (ch) => ch.toUpperCase())
    .trim();
}

export async function listSfxLibrary(categoryFilter?: SfxCategory): Promise<SfxLibraryItem[]> {
  await ensureBuiltinSfxLibrary();
  const libRoot = storage.resolveSafePath('sfx_library');
  const rootMeta = await readMetadataOverrides(libRoot);
  const builtinByPath = new Map<string, BuiltinSfxSpec>();
  for (const spec of BUILTIN_SFX_SPECS) {
    builtinByPath.set(`${spec.category}/${spec.filename}`, spec);
  }

  const items: SfxLibraryItem[] = [];
  const categoriesToScan = categoryFilter ? [categoryFilter] : SFX_CATEGORIES;

  for (const category of categoriesToScan) {
    const catDir = path.join(libRoot, category);
    if (!fs.existsSync(catDir)) continue;
    const catMeta = await readMetadataOverrides(catDir);
    const entries = await fs.promises.readdir(catDir, { withFileTypes: true });
    for (const entry of entries) {
      if (!entry.isFile()) continue;
      const ext = path.extname(entry.name).toLowerCase();
      if (!SUPPORTED_SFX_EXTS.has(ext)) continue;

      const absPath = storage.resolveSafePath(path.join('sfx_library', category, entry.name));
      const stat = fs.statSync(absPath);
      if (stat.size < 128) continue;

      const relPath = path.posix.join('sfx_library', category, entry.name);
      const spec = builtinByPath.get(`${category}/${entry.name}`);
      const override =
        catMeta[entry.name] ??
        rootMeta[`${category}/${entry.name}`] ??
        rootMeta[entry.name];

      const durationSec = spec
        ? spec.durationSec
        : await probeAudioDuration(absPath);

      const cleanStem = path
        .basename(entry.name, ext)
        .toLowerCase()
        .replace(/[^a-z0-9_-]+/g, '-');

      items.push({
        id: spec?.id ?? `custom-${category}-${cleanStem}`,
        name: override?.name?.trim() || spec?.name || prettifyFilename(entry.name),
        category,
        subType: override?.subType?.trim() || spec?.subType || 'custom',
        tags:
          Array.isArray(override?.tags) && override.tags.length > 0
            ? override.tags.map((t) => String(t).toLowerCase())
            : spec?.tags ?? [category, ...prettifyFilename(entry.name).toLowerCase().split(/\s+/)],
        relativePath: relPath,
        filename: entry.name,
        format: ext === '.mp3' ? 'mp3' : 'wav',
        durationSec,
        defaultVolume:
          typeof override?.defaultVolume === 'number' && Number.isFinite(override.defaultVolume)
            ? Math.max(0.1, Math.min(1.2, override.defaultVolume))
            : spec?.defaultVolume ?? 0.62,
        energy:
          override?.energy === 'low' || override?.energy === 'medium' || override?.energy === 'high'
            ? override.energy
            : spec?.energy ?? 'medium',
        license:
          override?.license?.trim() ||
          (spec ? LICENSE_BUILTIN : 'Biblioteca Personalizada do Usuário'),
        source: spec ? 'builtin' : 'custom',
      });
    }
  }

  return items.sort((a, b) => {
    if (a.category !== b.category) {
      return SFX_CATEGORIES.indexOf(a.category) - SFX_CATEGORIES.indexOf(b.category);
    }
    if (a.source !== b.source) return a.source === 'builtin' ? -1 : 1;
    return a.name.localeCompare(b.name, 'pt-BR');
  });
}

export async function resolveSfxFileById(sfxId: string): Promise<{ item: SfxLibraryItem; absPath: string } | null> {
  const items = await listSfxLibrary();
  const found = items.find((item) => item.id === sfxId);
  if (!found) return null;
  const absPath = storage.resolveSafePath(found.relativePath);
  if (!fs.existsSync(absPath)) return null;
  return { item: found, absPath };
}

export function resolveSafeSfxFileByCategoryAndName(
  category: string,
  filename: string
): string | null {
  if (!isValidCategory(category)) return null;
  if (!/^[a-zA-Z0-9._-]+$/.test(filename)) return null;
  const ext = path.extname(filename).toLowerCase();
  if (!SUPPORTED_SFX_EXTS.has(ext)) return null;
  const rel = path.posix.join('sfx_library', category, filename);
  if (!storage.fileExists(rel)) return null;
  return storage.resolveSafePath(rel);
}
