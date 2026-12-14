"""Check the ZIP classes used on first YouTube import in an optimized Android APK."""

from pathlib import Path
import subprocess
import sys
import xml.etree.ElementTree as ET

# Commons Compress 1.12 registers these via Class.newInstance() in ExtraFieldUtils.
ZIP_FIELDS = """
AsiExtraField X5455_ExtendedTimestamp X7875_NewUnix JarMarker UnicodePathExtraField
UnicodeCommentExtraField Zip64ExtendedInformationExtraField X000A_NTFS X0014_X509Certificates
X0015_CertificateIdForFile X0016_CertificateIdForCentralDirectory X0017_StrongEncryptionHeader
X0019_EncryptionRecipientCertificateList
""".split()


def check(apk, mapping):
    names = {}
    with Path(mapping).open(encoding="utf-8") as lines:
        for line in lines:
            if line.startswith("org.apache.commons.compress.archivers.zip."):
                original, renamed = line.strip().removesuffix(":").split(" -> ")
                names[original.rsplit(".", 1)[1]] = renamed

    api = ET.fromstring(subprocess.check_output(["dexdump", "-l", "xml", apk]))
    constructible = {
        ctor.get("type")
        for cls in api.iter("class")
        if cls.get("abstract") == "false" and cls.get("visibility") == "public"
        for ctor in cls.findall("constructor[@visibility='public']")
        if ctor.find("parameter") is None
    }
    missing = [field for field in ZIP_FIELDS if names.get(field) not in constructible]
    if missing:
        raise SystemExit(f"{apk} lacks public ZIP constructors for {', '.join(missing)}")
    print(f"{apk} retained all {len(ZIP_FIELDS)} ZIP constructors")


if __name__ == "__main__":
    if len(sys.argv) != 3:
        raise SystemExit("Usage: python3 tests/android_youtube.py RELEASE.apk mapping.txt")
    check(*sys.argv[1:])
