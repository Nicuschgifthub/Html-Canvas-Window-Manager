const test = require('node:test');
const { Bench, assert } = require('./bench.js');
const bench = new Bench();

const attribute = (name, feature, unit = 'None') => `<Attribute Name="${name}" Pretty="${name}" Feature="${feature}" PhysicalUnit="${unit}"/>`;
const channel = (a, offset, fn = '') => `<DMXChannel DMXBreak="1" Offset="${offset}" Geometry="Base"><LogicalChannel Attribute="${a}"><ChannelFunction Name="${a}" Attribute="${a}" DMXFrom="0/1" Default="0/1" ${fn}/></LogicalChannel></DMXChannel>`;
const xml = `<GDTF DataVersion="1.2"><FixtureType Name="Spot" ShortName="Spot" Manufacturer="Test">
<AttributeDefinitions><Attributes>${attribute('Dimmer', 'Dimmer.Dimmer')}${attribute('Pan', 'Position.PanTilt', 'Angle')}${attribute('Control1', 'Control.Control')}</Attributes></AttributeDefinitions>
<PhysicalDescriptions><DMXProfiles><DMXProfile Name="Square"><Point DMXPercentage="0" CFC0="0" CFC1="0" CFC2="1" CFC3="0"/></DMXProfile>
<DMXProfile Name="Two parts"><Point DMXPercentage="0.5" CFC0="0.8" CFC1="0.4"/><Point DMXPercentage="0" CFC0="0" CFC1="1.6"/></DMXProfile></DMXProfiles></PhysicalDescriptions>
<Geometries><Geometry Name="Base"/></Geometries>
<DMXModes><DMXMode Name="Std" Geometry="Base"><DMXChannels>${channel('Dimmer', 1, 'DMXProfile="Square"')}${channel('Pan', '2,3', 'DMXProfile="Two parts" PhysicalFrom="-100" PhysicalTo="100"')}${channel('Control1', 4)}</DMXChannels>
<FTMacros><FTMacro Name="Lamp on"><MacroDMX><MacroDMXStep Duration="3"><MacroDMXValue DMXChannel="Base_Control1" Value="135/1"/><MacroDMXValue DMXChannel="Base_Dimmer" Value="0/1"/></MacroDMXStep>
<MacroDMXStep Duration="0.5"><MacroDMXValue DMXChannel="Base_Control1" Value="10/1"/></MacroDMXStep></MacroDMX></FTMacro><FTMacro Name="Empty"/></FTMacros></DMXMode></DMXModes>
<Protocols><FTRDM ManufacturerID="0x5253" DeviceModelID="0x79"><SoftwareVersionID Value="0x1"><DMXPersonality Value="0x1A" DMXMode="Std"/></SoftwareVersionID></FTRDM></Protocols></FixtureType></GDTF>`;
const [light] = bench.custom(xml, 1, 2);

test('DMX profiles', () => {
    const [dimmer, pan] = [light.channels[0].functions[0], light.channels[1].functions[0]];
    assert.equal(Math.round(FixturePatch.rawToPhysical(dimmer, 128) * 100), 25);
    assert.equal(FixturePatch.physicalToRaw(dimmer, 0.25), 128);
    assert.equal(Math.round(FixturePatch.rawToPhysical(pan, 32768)), 60);
    for (const degrees of [-100, -33, 0, 59, 61, 100]) {
        assert.ok(Math.abs(FixturePatch.rawToPhysical(pan, FixturePatch.physicalToRaw(pan, degrees)) - degrees) < 0.05, `${degrees}`);
    }
    bench.run('1'); bench.run('Pan At 60');
    assert.ok(Math.abs(bench.out(1, 'Pan')[0] - 50) <= 1);
    bench.clear();
});

test('macros of the fixture type', () => {
    const control = () => [bench.out(1, 'Control1')[0], bench.out(1, 'Dimmer')[0]];
    bench.run('1'); bench.run('Dimmer At 100');
    const before = control();
    assert.match(bench.run('Macro "lamp ON"'), /1 light/);
    assert.deepEqual(control(), [53, 0]);
    bench.wait(2900);
    assert.deepEqual(control(), [53, 0]);
    bench.wait(200);
    assert.deepEqual(control(), [4, 100]);
    bench.wait(600);
    assert.deepEqual(control(), before);
    assert.equal(bench.engine.macros.running, false);

    bench.run('Macro Lamp on'); bench.run('Macro Off');
    assert.deepEqual(control(), before);
    assert.match(bench.error('Macro Lamp of'), /Lamp on/);
    bench.clear();
    assert.match(bench.error('Macro Lamp on'), /select/);
});

test('how a light is built', () => {
    const parts = `<GDTF DataVersion="1.2"><FixtureType Name="Built" Manufacturer="Test"><AttributeDefinitions><Attributes>${attribute('Dimmer', 'Dimmer.Dimmer')}</Attributes></AttributeDefinitions>
        <Models><Model Name="Box" Length="0.4" Width="0.3" Height="0.1" PrimitiveType="Cube"/><Model Name="Shape" Length="0.2" Width="0.2" Height="0.35" PrimitiveType="Undefined"/><Model Name="Empty" Length="0" Width="0" Height="0"/></Models>
        <Geometries><Geometry Name="Base" Model="Box" Position="{1,0,0,0}{0,1,0,0}{0,0,1,-0.1}{0,0,0,1}"><Geometry Name="Arm" Position="{1,0,0,0}{0,0,-1,0}{0,1,0,-0.2}{0,0,0,1}">
        <Beam Name="Lens" Position="{1,0,0,0}{0,1,0,0}{0,0,1,-0.5}{0,0,0,1}" BeamRadius="0.07" BeamAngle="12" ColorTemperature="6500" ColorRenderingIndex="92"/></Geometry></Geometry></Geometries>
        <DMXModes><DMXMode Name="Std" Geometry="Base"><DMXChannels>${channel('Dimmer', 1)}</DMXChannels></DMXMode></DMXModes></FixtureType></GDTF>`;
    const type = GDTFParser.parseDescription(parts);
    assert.deepEqual(type.models, { Box: { size: [0.4, 0.3, 0.1], mesh: false }, Shape: { size: [0.2, 0.2, 0.35], mesh: true } });
    const [base] = type.geometry, [arm] = base.children, [lens] = arm.children;
    assert.deepEqual([base.pos, base.mat], [[0, 0, -0.1], undefined]);
    assert.deepEqual([arm.pos, arm.mat], [[0, 0, -0.3], [1, 0, 0, 0, 0, -1, 0, 1, 0]]);
    bench.near(lens.pos, [0, 0.5, -0.3], 0.001);
    assert.deepEqual([lens.beam.radius, lens.beam.beamAngle, lens.beam.colorTemperature, lens.beam.colorRenderingIndex], [0.07, 12, 6500, 92]);
});

test('RDM names', () => {
    assert.deepEqual(light.type.rdm, { manufacturerId: '0x5253', deviceModelId: '0x79', personalities: [{ software: '0x1', value: 26, mode: 'Std' }] });
    assert.equal(light.macros.length, 1);
});

test('a light file that is cut off is refused', () => {
    const xml = '<A x="1"><!-- note --><B>text</B><C/></A>';
    assert.equal(GDTFXml.parse(xml).children[0].children.length, 2);
    for (let n = 1; n < xml.length; n++) assert.throws(() => GDTFXml.parse(xml.slice(0, n)), /not complete/, xml.slice(0, n));
});
