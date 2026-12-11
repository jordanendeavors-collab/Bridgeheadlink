Bridgehead Recorder kit
=======================

Two files, no outside libraries, nothing to install. Works in any page served over https.

  bh-recorder.js   record, pause, save every few seconds, rescue a cut-off take,
                   live words (dictation), WAV export, file names with the date
  bh-lock.js       locks a voicemail so only the owner key can open it

Add to a page
-------------
  <script src="/recorder-kit/bh-recorder.js"></script>

  const rec = BHRecorder.create({
    keep: true,                 // save to this device as it records
    label: 'Idea',              // goes in the file name
    raw: true,                  // music mode: no echo cancel, no noise cut, no auto volume
    onTick: ms => clock.textContent = BHRecorder.clock(ms),
    onLevel: v => meter.style.width = (v * 100) + '%',
    onStop: r => { player.src = URL.createObjectURL(r.blob); }
  });
  await rec.start();   // ... rec.pause(); rec.resume(); await rec.stop();

  Saved takes:  await BHRecorder.list()   await BHRecorder.get(id)   await BHRecorder.remove(id)
  Cut-off take: await BHRecorder.recover()   (call once on page load)
  WAV:          const wav = await BHRecorder.toWav(blob)
  File name:    BHRecorder.fileName(Date.now(), 'Idea', 'm4a')  ->  "2026-12-11 0930 Idea.m4a"

Math Beats Studio note (do not edit Ceedabu from this kit; copy the two files in)
--------------------------------------------------------------------------------
1. Copy recorder-kit/bh-recorder.js into the studio's public folder.
2. Record with raw: true so the take is not "cleaned up" like a phone call.
3. Load a take into the sampler or a track:
     const ctx = studioAudioContext;              // the studio's own AudioContext
     const buf = await BHRecorder.toAudioBuffer(r.blob, ctx);
     // hand buf to the sampler pad or track like any loaded sample
4. Export for a DAW: const wav = await BHRecorder.toWav(r.blob);
5. Voicemail from Math Beats fans: link to
     https://bridgeheadlink.com/voicemail?from=mathbeats
   Messages land in the Bridgehead voicemail inbox marked "Math Beats Studio".
   (Stays closed until the privacy notice is up; see the Install SOP.)
6. The studio page needs  Permissions-Policy: microphone=(self)  in its own headers.

Limits worth knowing
--------------------
- iPhone stops the mic when the screen locks. Keep the screen on for long takes.
- Live words use Apple's or Google's speech service, so audio leaves the phone for that part.
- Android: live words and recording fight over the mic; live words default off there.
