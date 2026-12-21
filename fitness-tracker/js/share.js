// Hand files to the iOS share sheet (Save to Files, AirDrop, Mail...) when the
// browser supports sharing files; otherwise download them.
//
// Call this straight from a tap handler and build the File objects before
// calling it: iOS only allows share() during the tap ("user activation").

/** Returns 'shared', 'downloaded' or 'cancelled'. */
export async function shareOrDownload(files, title) {
  if (navigator.canShare && navigator.canShare({ files })) {
    try {
      await navigator.share({ files, title });
      return 'shared';
    } catch (e) {
      if (e && e.name === 'AbortError') return 'cancelled'; // user closed the share sheet
      // Any other failure: fall through to a download so the export still happens.
    }
  }
  files.forEach((f, i) => setTimeout(() => download(f), i * 400)); // stagger: browsers drop rapid multi-downloads
  return 'downloaded';
}

function download(file) {
  const url = URL.createObjectURL(file);
  const a = document.createElement('a');
  a.href = url;
  a.download = file.name;
  document.body.append(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 10000);
}
