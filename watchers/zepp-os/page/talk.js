import * as hmUI from '@zos/ui'
import { create, id, codec } from '@zos/media'
import { statSync } from '@zos/fs'
import { BasePage } from '@zeppos/zml/base-page'

const FILE = 'voice.opus'

// Tap to record, tap to stop; the .opus goes by TransferFile to the side service, which does POST /voz.
Page(
  BasePage({
    build() {
      this.status = hmUI.createWidget(hmUI.widget.TEXT, {
        x: 40, y: 90, w: 400, h: 140, color: 0xffffff, text_size: 30,
        align_h: hmUI.align.CENTER_H, text_style: hmUI.text_style.WRAP,
        text: 'Tap to talk',
      })
      this.button = hmUI.createWidget(hmUI.widget.BUTTON, {
        x: 120, y: 260, w: 240, h: 120, radius: 60, text_size: 34,
        normal_color: 0x1f4e9c, press_color: 0x555555, text: 'Record',
        click_func: () => (this.recording ? this.stop() : this.record()),
      })
    },
    record() {
      try {
        this.recorder = this.recorder || create(id.RECORDER)
        this.recorder.setFormat(codec.OPUS, { target_file: 'data://' + FILE })
        this.recorder.start()
      } catch (e) {
        return this.show('Recording failed: ' + ((e && e.message) || e))
      }
      this.recording = true
      this.button.setProperty(hmUI.prop.TEXT, 'Stop')
      this.show('Recording...')
    },
    stop() {
      this.recording = false
      this.button.setProperty(hmUI.prop.TEXT, 'Record')
      try {
        this.recorder.stop()
      } catch (e) {
        return this.show('Stop failed: ' + ((e && e.message) || e))
      }
      const info = statSync({ path: FILE })
      if (!info || !info.size) return this.show('Empty recording: the microphone captured nothing')
      this.send(info.size)
    },
    send(size) {
      this.show('Sending ' + Math.round(size / 1024) + ' KB...')
      const task = this.sendFile('data://' + FILE, { kind: 'voice' })
      task.on('change', (ev) => {
        const state = (ev && ev.data && ev.data.readyState) || task.readyState
        if (state === 'transferred') this.show('On the phone, sending to the bridge...')
        if (state === 'error' || state === 'canceled') this.show('Transfer failed: ' + state)
      })
    },
    onCall(msg) {
      if (!msg || msg.method !== 'voice.result') return
      const error = msg.params && msg.params.error
      this.show(error ? 'Bridge refused: ' + error : 'Sent')
    },
    show(text) {
      this.status.setProperty(hmUI.prop.TEXT, text)
    },
    onDestroy() {
      // Reports of the Recorder locking up on the GTR4 when a page leaves without releasing it.
      if (this.recording) this.recorder.stop()
      if (this.recorder && this.recorder.destroy) this.recorder.destroy()
    },
  }),
)
