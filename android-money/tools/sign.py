"""Signs the app's file on the owner's computer (APK Signature Scheme v2; the app needs Android 8, which reads it).

    python android-money/tools/sign.py <unsigned.apk> <signed.apk> <folder with dts-money.p12, cert.pem, password.txt>

Nothing is downloaded for it and no tool of the build is run here: Python's own library and OpenSSL. The key stays in its folder, its password is read by
OpenSSL from the file and never shown. GitHub's build checks the result with Google's own `apksigner` (.github/workflows/dts-money-android.yml).
https://source.android.com/docs/security/features/apksigning/v2
"""
import base64
import hashlib
import os
import re
import struct
import subprocess
import sys

RSA_SHA256 = 0x0103
SCHEME_V2 = 0x7109871A
MAGIC = b"APK Sig Block 42"
CHUNK = 1 << 20


def sized(b: bytes) -> bytes:
    return struct.pack("<I", len(b)) + b


def main(unsigned: str, signed: str, keys: str) -> None:
    apk = open(unsigned, "rb").read()
    end = apk.rfind(b"PK\x05\x06")
    if end < 0 or end + 22 + struct.unpack_from("<H", apk, end + 20)[0] != len(apk):
        sys.exit("not a whole zip file")
    size, start = struct.unpack_from("<II", apk, end + 12)
    if start + size != end:
        sys.exit("something stands between the zip's list and its end")
    if apk[start - 16:start] == MAGIC:
        sys.exit("already signed")

    # The three parts, in pieces of 1 MB. The end still names the place where the signature will begin.
    pieces = [part[i:i + CHUNK] for part in (apk[:start], apk[start:end], apk[end:]) for i in range(0, len(part), CHUNK)]
    each = b"".join(hashlib.sha256(b"\xa5" + sized(p)).digest() for p in pieces)
    whole = hashlib.sha256(b"\x5a" + struct.pack("<I", len(pieces)) + each).digest()

    pem = open(os.path.join(keys, "cert.pem"), encoding="ascii").read()
    cert = base64.b64decode(re.search(r"-----BEGIN CERTIFICATE-----(.+?)-----END", pem, re.S).group(1))

    def openssl(*args: str, given: bytes = b"") -> bytes:
        return subprocess.run(["openssl", *args], input=given, capture_output=True, check=True).stdout

    public = openssl("x509", "-in", os.path.join(keys, "cert.pem"), "-pubkey", "-noout")
    public = openssl("pkey", "-pubin", "-outform", "DER", given=public)

    data = sized(sized(struct.pack("<I", RSA_SHA256) + sized(whole))) + sized(sized(cert)) + sized(b"")
    signature = openssl("dgst", "-sha256", "-sign", os.path.join(keys, "dts-money.p12"), "-passin", "file:" + os.path.join(keys, "password.txt"), given=data)
    signer = sized(data) + sized(sized(struct.pack("<I", RSA_SHA256) + sized(signature))) + sized(public)
    value = sized(sized(signer))

    pair = struct.pack("<QI", 4 + len(value), SCHEME_V2) + value
    length = struct.pack("<Q", len(pair) + 8 + len(MAGIC))
    block = length + pair + length + MAGIC
    tail = bytearray(apk[end:])
    struct.pack_into("<I", tail, 16, start + len(block))
    with open(signed, "wb") as out:
        out.write(apk[:start] + block + apk[start:end] + tail)
    print("signed,", os.path.getsize(signed), "bytes, certificate", ":".join(re.findall("..", hashlib.sha256(cert).hexdigest().upper())))


if __name__ == "__main__":
    main(*sys.argv[1:4])
