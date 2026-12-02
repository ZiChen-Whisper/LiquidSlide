"""Package a blank PowerPoint .pptm containing the compiled LiquidSlideNative.bas."""
from pathlib import Path
from subprocess import check_output
from sys import argv
from tempfile import NamedTemporaryFile
from xml.etree import ElementTree as ET
from zipfile import ZIP_DEFLATED, ZipFile

root = Path(__file__).resolve().parent
ui = check_output(["node", "--input-type=module", "-e",
                   "import {nativeRibbon, initialSlots} from './native-ribbon.mjs'; process.stdout.write(nativeRibbon(initialSlots));"], cwd=root)
with ZipFile(argv[1]) as project, NamedTemporaryFile(dir=root / "native", delete=False) as temp:
    assert "ppt/vbaProject.bin" in project.namelist(), "Save the imported VBA module in PowerPoint first"
    with ZipFile(temp, "w", ZIP_DEFLATED) as out:
        for name in project.namelist():
            data = project.read(name)
            if name == "[Content_Types].xml":
                data = data.replace(b"presentation.macroEnabled.main+xml", b"addin.macroEnabled.main+xml")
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
Path(temp.name).replace(root / "native/LiquidSlideNative.ppam")
