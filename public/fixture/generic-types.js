/*
 * GenericTypes: simple built-in lights for everything without a GDTF file
 * (dimmer, RGB, RGBW, a single channel …). They are written as a small GDTF
 * description, so the rest of the console treats them like any other type.
 */

class GenericTypes {
    static get ATTRIBUTES() {
        return {
            Dimmer: ['Dim', 'Dimmer.Dimmer', 'LuminousIntensity'],
            Shutter1: ['Sh', 'Beam.Beam', 'None'],
            Shutter1Strobe: ['Strobe', 'Beam.Beam', 'Frequency'],
            Pan: ['P', 'Position.PanTilt', 'Angle'],
            Tilt: ['T', 'Position.PanTilt', 'Angle'],
            Zoom: ['Zoom', 'Focus.Focus', 'Angle'],
            ColorAdd_R: ['R', 'Color.RGB', 'ColorComponent'],
            ColorAdd_G: ['G', 'Color.RGB', 'ColorComponent'],
            ColorAdd_B: ['B', 'Color.RGB', 'ColorComponent'],
            ColorAdd_W: ['W', 'Color.RGB', 'ColorComponent'],
            ColorAdd_WW: ['WW', 'Color.RGB', 'ColorComponent'],
            ColorAdd_CW: ['CW', 'Color.RGB', 'ColorComponent'],
            ColorAdd_RY: ['A', 'Color.RGB', 'ColorComponent'],
            ColorAdd_UV: ['UV', 'Color.RGB', 'ColorComponent'],
            ColorSub_C: ['C', 'Color.RGB', 'ColorComponent'],
            ColorSub_M: ['M', 'Color.RGB', 'ColorComponent'],
            ColorSub_Y: ['Y', 'Color.RGB', 'ColorComponent'],
            Control1: ['Ctrl', 'Control.Control', 'None']
        };
    }

    /* Mode: letters separated by spaces, "2" behind one = 16 bit, "-" = unused channel. */
    static get LIST() {
        return [
            { name: 'Dimmer', modes: { '8 bit': 'D', '16 bit': 'D2' } },
            { name: 'LED', modes: {
                RGB: 'R G B', RGBW: 'R G B W', RGBA: 'R G B A', 'RGBWA+UV': 'R G B W A UV',
                'Dim RGB': 'D R G B', 'Dim RGBW': 'D R G B W', 'Dim RGBW Strobe': 'D R G B W S', 'RGBW Dim Strobe': 'R G B W D S',
                'Dim RGBWA+UV': 'D R G B W A UV', 'Warm Cold': 'WW CW', 'Dim Warm Cold': 'D WW CW'
            } },
            { name: 'Moving Head', moving: true, modes: {
                'Pan Tilt 16 bit, Dim RGBW': 'P2 T2 D S R G B W Z', 'Pan Tilt 8 bit, Dim RGBW': 'P T D S R G B W Z', 'Pan Tilt 16 bit, Dim CMY': 'P2 T2 D S C M Y Z'
            } },
            { name: 'Strobe', modes: { 'Dim Strobe': 'D S', 'Strobe Dim': 'S D' } },
            { name: 'Channel', modes: { '1 channel': 'X', '1 channel 16 bit': 'X2' } }
        ];
    }

    static get LETTERS() {
        return {
            D: 'Dimmer', S: 'Shutter1', P: 'Pan', T: 'Tilt', Z: 'Zoom', R: 'ColorAdd_R', G: 'ColorAdd_G', B: 'ColorAdd_B', W: 'ColorAdd_W',
            WW: 'ColorAdd_WW', CW: 'ColorAdd_CW', A: 'ColorAdd_RY', UV: 'ColorAdd_UV', C: 'ColorSub_C', M: 'ColorSub_M', Y: 'ColorSub_Y', X: 'Control1'
        };
    }

    static isGeneric(type) {
        return !!type && type.source?.generic === true;
    }

    static create(name) {
        const def = GenericTypes.LIST.find(t => t.name === name);
        if (!def) throw new Error(`There is no generic "${name}"`);
        const type = GDTFParser.parseDescription(GenericTypes._description(def));
        type.source = { generic: true, fileName: null, size: 0 };
        return type;
    }

    static _description(def) {
        const attributes = Object.entries(GenericTypes.ATTRIBUTES)
            .map(([name, [pretty, feature, unit]]) => `<Attribute Name="${name}" Pretty="${pretty}" Feature="${feature}" PhysicalUnit="${unit}"/>`).join('');
        const at = (z) => `{1,0,0,0}{0,1,0,0}{0,0,1,${z}}{0,0,0,1}`;
        const sizes = def.moving ? { Base: [0.3, 0.25, 0.1], Yoke: [0.34, 0.1, 0.3], Head: [0.26, 0.2, 0.36] } : { Base: [0.25, 0.25, 0.3] };
        const models = Object.entries(sizes).map(([name, [l, w, h]]) => `<Model Name="${name}" Length="${l}" Width="${w}" Height="${h}" PrimitiveType="Undefined"/>`).join('');
        const beam = `<Beam Name="Beam" Position="${at(def.moving ? -0.18 : -0.15)}" BeamAngle="${def.moving ? 12 : 30}" FieldAngle="${def.moving ? 14 : 40}"/>`;
        const geometry = def.moving
            ? `<Geometry Name="Base" Model="Base" Position="${at(0)}"><Axis Name="Yoke" Model="Yoke" Position="${at(-0.1)}"><Axis Name="Head" Model="Head" Position="${at(-0.26)}">${beam}</Axis></Axis></Geometry>`
            : `<Geometry Name="Base" Model="Base" Position="${at(0)}">${beam}</Geometry>`;
        const modes = Object.entries(def.modes).map(([name, letters]) => `<DMXMode Name="${name}" Geometry="Base"><DMXChannels>${GenericTypes._channels(def, letters)}</DMXChannels></DMXMode>`).join('');
        return `<?xml version="1.0"?><GDTF DataVersion="1.2"><FixtureType Name="${def.name}" ShortName="${def.name}" LongName="Generic ${def.name}" Manufacturer="Generic" FixtureTypeID="generic-${def.name.toLowerCase().replace(/ /g, '-')}">`
            + `<AttributeDefinitions><FeatureGroups/><Attributes>${attributes}</Attributes></AttributeDefinitions><Models>${models}</Models><Geometries>${geometry}</Geometries><DMXModes>${modes}</DMXModes></FixtureType></GDTF>`;
    }

    static _channels(def, letters) {
        let offset = 1;
        return letters.split(' ').map(token => {
            const wide = token.endsWith('2');
            const attribute = GenericTypes.LETTERS[wide ? token.slice(0, -1) : token];
            const offsets = wide ? `${offset},${offset + 1}` : `${offset}`;
            offset += wide ? 2 : 1;
            const moves = attribute === 'Pan' || attribute === 'Tilt';
            const geometry = attribute === 'Pan' ? 'Yoke' : attribute === 'Tilt' ? 'Head' : 'Beam';
            const [from, to] = attribute === 'Pan' ? [-270, 270] : attribute === 'Tilt' ? [-135, 135] : attribute === 'Zoom' ? [6, 50] : [0, 1];
            const start = moves ? '128/1' : attribute === 'Zoom' ? '128/1' : /^ColorAdd_[RGB]$/.test(attribute) ? '255/1' : '0/1';
            const functions = attribute === 'Shutter1'
                ? '<ChannelFunction Name="Open" Attribute="Shutter1" DMXFrom="0/1" Default="0/1"><ChannelSet Name="Open" DMXFrom="0/1"/></ChannelFunction>'
                    + '<ChannelFunction Name="Strobe" Attribute="Shutter1Strobe" DMXFrom="8/1" Default="8/1" PhysicalFrom="1" PhysicalTo="20"/>'
                : `<ChannelFunction Name="${attribute}" Attribute="${attribute}" DMXFrom="0/1" Default="${start}" PhysicalFrom="${from}" PhysicalTo="${to}"/>`;
            const highlight = moves || attribute === 'Zoom' || attribute === 'Control1' ? 'None' : attribute === 'Shutter1' || attribute.startsWith('ColorSub') || attribute === 'ColorAdd_UV' ? '0/1' : '255/1';
            return `<DMXChannel DMXBreak="1" Offset="${offsets}" Geometry="${geometry}" Highlight="${highlight}"><LogicalChannel Attribute="${attribute}">${functions}</LogicalChannel></DMXChannel>`;
        }).join('');
    }
}

globalThis.GenericTypes = GenericTypes;
if (typeof module !== 'undefined') module.exports = GenericTypes;
