import { expect, jest, test } from '@jest/globals';
import { DeviceEventEmitter, NativeModules } from 'react-native';

jest.mock('react-native-mmkv', () => ({ createMMKV: () => ({}) }));

const chats = jest.fn(() => new Promise<never[]>(() => {}));
NativeModules.GlideTelegram = { available: true, chats };
const { TelegramService } = require('../src/services/TelegramService');

test('a chat list reload after a change does not reuse the older request', () => {
    const first = TelegramService.chats(100);
    expect(TelegramService.chats(100)).toBe(first);
    DeviceEventEmitter.emit('GlideTelegramChat');
    expect(TelegramService.chats(100)).not.toBe(first);
    expect(chats).toHaveBeenCalledTimes(2);
});
