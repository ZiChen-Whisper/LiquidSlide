"""Package a blank PowerPoint .pptm containing the compiled native VBA modules."""
from pathlib import Path
from subprocess import check_output
from sys import argv
from tempfile import NamedTemporaryFile
from xml.etree import ElementTree as ET
from zipfile import ZIP_DEFLATED, ZipFile

root = Path(__file__).resolve().parent

def ribbon(appearance):
    script = ("import {nativeRibbon, initialSlots} from './native-ribbon.mjs'; "
              "process.stdout.write(nativeRibbon(initialSlots, 'zh', process.argv[1]));")
    return check_output(["node", "--input-type=module", "-e", script, appearance], cwd=root)


ui = ribbon("light")
with ZipFile(argv[1]) as project, NamedTemporaryFile(dir=root / "native", delete=False) as temp:
    assert "ppt/vbaProject.bin" in project.namelist(), "Save the imported VBA module in PowerPoint first"
    assert b"LSStudioCommand" in project.read("ppt/vbaProject.bin"), "Import and save RibbonCommands.bas in PowerPoint first"
    with ZipFile(temp, "w", ZIP_DEFLATED) as out:
        for name in project.namelist():
            data = project.read(name)
            if name == "[Content_Types].xml":
                data = data.replace(b"presentation.macroEnabled.main+xml", b"addin.macroEnabled.main+xml")
                if b'Extension="png"' not in data:
                    data = data.replace(b"</Types>", b'<Default Extension="png" ContentType="image/png"/></Types>')
            elif name == "_rels/.rels":
                doc = ET.fromstring(data)
                ns = doc.tag.split("}")[0] + "}"
                ET.register_namespace("", ns[1:-1])
                ET.SubElement(doc, ns+"Relationship", Id="LSNativeRibbon",
                              Type="http://schemas.microsoft.com/office/2006/relationships/ui/extensibility",
                              Target="customUI/customUI.xml")
                data = ET.tostring(doc, encoding="utf-8", xml_declaration=True)
            out.writestr(name, data)
        out.writestr("customUI/customUI.xml", ui)
        relationships = ET.Element("Relationships", xmlns="http://schemas.openxmlformats.org/package/2006/relationships")
        images = {button.attrib["image"] for layout in (ui, ribbon("dark")) for button in ET.fromstring(layout).iter()
                  if "image" in button.attrib}
        for image in sorted(images):
            key = image.removeprefix("LSIcon_")
            filename = key + ".png"
            out.write(root / "icons" / (key.replace("_dark", "-dark") + "-80.png"), "customUI/" + filename)
            ET.SubElement(relationships, "Relationship", Id=image, Target=filename,
                          Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/image")
        out.writestr("customUI/_rels/customUI.xml.rels", ET.tostring(relationships, encoding="utf-8"))
Path(temp.name).replace(root / "native/LiquidSlideNative.ppam")
