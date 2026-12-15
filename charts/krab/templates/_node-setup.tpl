{{/*
Extend the pinned Kata pipeline between artifact installation and CRI setup.
The dispatcher advertises the node only after this stage also succeeds.
Cleanup removes KRAB's host service before Kata artifacts disappear.
*/}}
{{- define "kata-deploy.perNodeJob" -}}
{{- $root := .root -}}
{{- $job := include "krab.kata.perNodeJobBase" . | fromYaml -}}
{{- $pod := $job.spec.template.spec -}}
{{- /* Fabric settings exist only in the umbrella chart, so its ConfigMap
       must also feed the dependency's node jobs. */ -}}
{{- $configMap := printf "%s-runtime-configs" $root.Release.Name -}}
{{- $volumes := list -}}
{{- range $volume := $pod.volumes -}}
  {{- if ne $volume.name "custom-configs" -}}
    {{- $volumes = append $volumes $volume -}}
  {{- end -}}
{{- end -}}
{{- $_ := set $pod "volumes" (append $volumes (dict "name" "custom-configs" "configMap" (dict "name" $configMap))) -}}
{{- range $container := concat $pod.initContainers $pod.containers -}}
  {{- $env := list -}}
  {{- range $item := $container.env -}}
    {{- if and (eq $container.name "artifacts") (eq $item.name "SHIMS_X86_64") -}}
      {{- $env = append $env (dict "name" "SHIMS_X86_64" "valueFrom" (dict "configMapKeyRef" (dict "name" $configMap "key" "krab-artifact-shims-x86-64"))) -}}
    {{- else if ne $item.name "CUSTOM_RUNTIMES_ENABLED" -}}
      {{- $env = append $env $item -}}
    {{- end -}}
  {{- end -}}
  {{- $_ := set $container "env" (append $env (dict "name" "CUSTOM_RUNTIMES_ENABLED" "valueFrom" (dict "configMapKeyRef" (dict "name" $configMap "key" "krab-custom-runtimes-enabled")))) -}}
  {{- $mounts := list -}}
  {{- range $mount := $container.volumeMounts -}}
    {{- if ne $mount.name "custom-configs" -}}
      {{- $mounts = append $mounts $mount -}}
    {{- end -}}
  {{- end -}}
  {{- $_ := set $container "volumeMounts" (append $mounts (dict "name" "custom-configs" "mountPath" "/custom-configs" "readOnly" true)) -}}
{{- end -}}
{{- $settings := $root.Values.global.krab -}}
{{- $args := list "prepare-node" "--host-root" "/host" "--owner" (printf "%s/%s" $root.Release.Namespace $root.Release.Name) -}}
{{- if eq .stage "cleanup" -}}
  {{- $args = append $args "--remove" -}}
{{- else -}}
  {{- if $settings.continuousConformance -}}
    {{- $args = append $args "--continuous-conformance" -}}
    {{- $args = concat $args (list "--deployment-policy" (toJson $settings.conformancePolicy)) -}}
  {{- end -}}
  {{- range $tee := $settings.nvidiaCpuTees -}}
    {{- $args = concat $args (list "--cpu-tee" $tee) -}}
  {{- end -}}
{{- end -}}
{{- $prefix := default "" $root.Values.env.installationPrefix -}}
{{- $directory := printf "%s/opt/kata" $prefix -}}
{{- with $root.Values.env.multiInstallSuffix -}}
  {{- $directory = printf "%s-%s" $directory . -}}
{{- end -}}
{{- $args = concat $args (list "--install-dir" $directory) -}}
{{- $args = concat $args (list "--fabric-handler-file" "/custom-configs/krab-fabric-handler") -}}
{{- $container := dict "name" "krab-node-setup" "image" $settings.nodeImage "command" (list "/usr/local/bin/krab-preflight") "args" $args "securityContext" (dict "privileged" true) "volumeMounts" (list (dict "name" "krab-host-root" "mountPath" "/host") (dict "name" "krab-host-proc" "mountPath" "/host/proc" "readOnly" true)) -}}
{{- if eq .stage "cleanup" -}}
  {{- $_ := set $pod "initContainers" (prepend $pod.initContainers $container) -}}
{{- else -}}
  {{- $_ := set $pod "initContainers" (append $pod.initContainers $container) -}}
{{- end -}}
{{- $_ := set $container "volumeMounts" (append $container.volumeMounts (dict "name" "custom-configs" "mountPath" "/custom-configs" "readOnly" true)) -}}
{{- $_ := set $pod "hostPID" true -}}
{{- $_ := set $pod "volumes" (concat $pod.volumes (list (dict "name" "krab-host-root" "hostPath" (dict "path" "/" "type" "Directory")) (dict "name" "krab-host-proc" "hostPath" (dict "path" "/proc" "type" "Directory")))) -}}
{{- toYaml $job -}}
{{- end -}}
