class HCWPositions {
    static get ROOM() { return { width: 1000, height: 700, margin: 16 }; }

    static getMiddleUserFocusPosition() {
        const { gx, gy } = HCWWindow._area();
        const { width, height, margin } = HCWPositions.ROOM;
        const between = (size, step, enough) => {
            if (size < enough) return [margin, size - margin * 2];
            return [step, Math.floor((size - 1) / step) * step - step * 2];
        };
        const [x, sx] = between(HCW.canvas.width, gx, width);
        const [y, sy] = between(HCW.canvas.height, gy, height);
        return { x, y, sx, sy };
    }
}
