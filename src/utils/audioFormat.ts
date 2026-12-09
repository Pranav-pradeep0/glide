// The Audio panel's words for a track's format (board 2c): "Dolby Digital 5.1", "Stereo · AAC".

const CODECS: Record<string, string> = {
    'audio/ac3': 'Dolby Digital',
    'audio/eac3': 'Dolby Digital Plus',
    'audio/eac3-joc': 'Dolby Atmos',
    'audio/true-hd': 'Dolby TrueHD',
    'audio/ac4': 'Dolby AC-4',
    'audio/vnd.dts': 'DTS',
    'audio/vnd.dts.hd': 'DTS-HD',
    'audio/mp4a-latm': 'AAC',
    'audio/opus': 'Opus',
    'audio/flac': 'FLAC',
    'audio/mpeg': 'MP3',
    'audio/vorbis': 'Vorbis',
};

/** Speaker channels as the player names them; mono and odd counts go unsaid. */
export const CHANNELS: Record<number, string> = { 2: 'Stereo', 6: '5.1', 7: '6.1', 8: '7.1' };

/** Dolby and DTS read as one name ("Dolby Digital 5.1"); the rest channels first ("Stereo · AAC"). */
export function audioFormat(codec?: string, channels?: number): string | undefined {
    const name = codec ? CODECS[codec] ?? codec.replace(/^audio\//, '').toUpperCase() : undefined;
    const ch = channels ? CHANNELS[channels] : undefined;
    if (name && /^(Dolby|DTS)/.test(name)) { return ch ? `${name} ${ch}` : name; }
    return [ch, name].filter(Boolean).join(' · ') || undefined;
}
