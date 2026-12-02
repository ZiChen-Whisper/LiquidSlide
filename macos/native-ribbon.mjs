// RibbonX callbacks fill these slots from the current preset order.
export const initialSlots = 32;
export function nativeRibbon(slots) {
  const buttons = Array.from({length:slots},(_,i) => {
    const n = i + 1;
    return '<button id="LSPin'+n+'" tag="'+n+'" getLabel="LSLabel" getVisible="LSVisible" onAction="LSClick" imageMso="ShapeFillColorPicker" size="large"/>';
  });
  return '<customUI xmlns="http://schemas.microsoft.com/office/2006/01/customui" onLoad="LSLoad"><ribbon><tabs><tab idMso="TabHome"><group id="LSNativePins" label="LiquidSlide" getVisible="LSGroupVisible">'+buttons.join('')+'</group></tab></tabs></ribbon></customUI>';
}
