/*
 * DMXHelper: conversions between DMX bytes (8 / 16 bit) and normalised 0..1
 * values.
 */

class DMXHelper {
    static dmxToFloat(byte) {
        return Math.min(Math.max(byte / 255, 0), 1);
    }

    static floatToDMX(value) {
        return Math.round(Math.min(Math.max(value, 0), 1) * 255);
    }

    static dmx2ToInt16Bit(coarse, fine) {
        return (coarse << 8) | fine;
    }

    static Int16BitToDmx2(value16bit) {
        return {
            coarse: (value16bit >> 8) & 0xFF,
            fine: value16bit & 0xFF
        };
    }

    static floatTo16Bit(value) {
        return Math.round(Math.min(Math.max(value, 0), 1) * 65535);
    }

    static floatToDmx2(value) {
        const val16 = this.floatTo16Bit(value);
        return this.Int16BitToDmx2(val16);
    }

    static Int16BitToFloat(value16bit) {
        return Math.min(Math.max(value16bit / 65535, 0), 1);
    }

    static dmxToPercent(byte) {
        return `${Math.round((byte / 255) * 100)}%`;
    }
}