// Runs in the Zepp phone app. settingsKey writes straight to the settingsStorage the side service reads.
AppSettingsPage({
  build() {
    return Section({}, [
      TextInput({ label: 'Bridge URL (https://...)', settingsKey: 'url' }),
      TextInput({ label: 'Token', settingsKey: 'token' }),
    ])
  },
})
