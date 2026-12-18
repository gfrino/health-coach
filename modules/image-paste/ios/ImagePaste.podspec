Pod::Spec.new do |s|
  s.name           = 'ImagePaste'
  s.version        = '1.0.0'
  s.summary        = 'Paste of copied photos in text inputs'
  s.description    = 'Adds Paste for copied images to the edit menu of React Native multiline text inputs.'
  s.author         = ''
  s.homepage       = 'https://docs.expo.dev/modules/'
  s.platforms      = {
    :ios => '16.4'
  }
  s.source         = { git: '' }
  s.static_framework = true

  s.dependency 'ExpoModulesCore'
  s.frameworks = 'UIKit'

  s.pod_target_xcconfig = {
    'DEFINES_MODULE' => 'YES',
  }

  s.source_files = "**/*.{h,m,mm,swift,hpp,cpp}"
end
