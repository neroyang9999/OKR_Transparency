# Run Storage, then Job, then Schedule after verifying a manual preview.
# For an interrupted Storage or Schedule stage, pass its printed -ResumeId.
[CmdletBinding()]
param(
    [Parameter(Mandatory)][ValidateSet('Storage', 'Job', 'Schedule')][string]$Stage,
    [ValidatePattern('^[a-z0-9][a-z0-9-]{1,61}[a-z0-9]$')][string]$Bucket,
    [ValidatePattern('^[a-z0-9-]+@(knowledge-base-496322\.iam|developer)\.gserviceaccount\.com$')][string]$OkrServiceAccount,
    [ValidatePattern('^us-west1-docker\.pkg\.dev/knowledge-base-496322/[\w./-]+(:[\w.-]+|@sha256:[a-f0-9]{64})$')][string]$Image,
    [string]$ResumeId
)

$ErrorActionPreference = 'Stop'
$project = 'knowledge-base-496322'
$region = 'us-west1'
$job = 'okr-ap-roster'
$publisher = "portal-api@$project.iam.gserviceaccount.com"

function Invoke-RosterGcloud {
    & gcloud @args "--project=$project" --quiet
    if ($LASTEXITCODE -ne 0) { throw "gcloud failed ($LASTEXITCODE). Stopping $Stage." }
}

if ($Stage -ne 'Schedule' -and (!$Bucket -or !$OkrServiceAccount -or $OkrServiceAccount -eq $publisher)) {
    throw 'Supply -Bucket (bare name) and a separate -OkrServiceAccount.'
}

if ($Stage -eq 'Storage') {
    $url = "gs://$Bucket"
    $temp = [IO.Path]::GetTempFileName()
    try {
        if (!$ResumeId) {
            # Lifecycle expiration allows daily overwrite. A bucket retention lock would block it.
            Set-Content -LiteralPath $temp -Encoding ascii -Value '{"rule":[{"action":{"type":"Delete"},"condition":{"age":3}}]}'
            Invoke-RosterGcloud storage buckets create $url "--location=$region" `
                --uniform-bucket-level-access --public-access-prevention --soft-delete-duration=0 "--lifecycle-file=$temp"
        }
        $created = Invoke-RosterGcloud storage buckets describe $url --raw '--format=value(timeCreated)'
        if (!$created -or ($ResumeId -and $ResumeId -ne $created)) { throw 'Bucket creation time mismatch.' }
        Write-Host "Storage retry only: -ResumeId '$created'"

        # Reject all but the new bucket's project convenience bindings. Never change inherited IAM.
        $old = Invoke-RosterGcloud storage buckets get-iam-policy $url --format=json | ConvertFrom-Json
        if (!$old.etag -or ($old.bindings.members -notmatch "^project(Owner|Editor|Viewer):$project$")) {
            throw 'Unexpected bucket policy. Review it before proceeding.'
        }

        $role = 'okrApRosterPublisher'
        $writer = "projects/$project/roles/$role"
        $perms = 'storage.objects.create,storage.objects.delete,storage.objects.get'
        $purpose = "Publish $url/ap-rd/latest.json"
        if (!$ResumeId -or !(Invoke-RosterGcloud iam roles list "--filter=name=$writer" '--format=value(name)')) {
            Invoke-RosterGcloud iam roles create $role --title=OkrApRosterPublisher "--description=$purpose" "--permissions=$perms" --stage=GA
        }
        $definition = Invoke-RosterGcloud iam roles describe $role --format=json | ConvertFrom-Json
        if ($definition.description -ne $purpose -or (($definition.includedPermissions | Sort-Object) -join ',') -ne $perms) {
            throw 'Unexpected publisher role. No binding was added.'
        }

        $condition = @{ title = 'ApRdLatest'; expression = "resource.name == 'projects/_/buckets/$Bucket/objects/ap-rd/latest.json'" }
        $policy = @{ version = 3; bindings = @(
            @{ role = $writer; members = @("serviceAccount:$publisher"); condition = $condition }
            @{ role = 'roles/storage.objectViewer'; members = @("serviceAccount:$OkrServiceAccount"); condition = $condition }
        ) }
        $policy | ConvertTo-Json -Depth 6 | Set-Content -LiteralPath $temp -Encoding ascii
        Invoke-RosterGcloud storage buckets set-iam-policy $url $temp "--etag=$($old.etag)"
    } finally {
        Remove-Item -LiteralPath $temp
    }
}

if ($Stage -eq 'Job') {
    if (!$Image -or $ResumeId) { throw 'Supply -Image to create a new preview job.' }
    Invoke-RosterGcloud run jobs create $job "--region=$region" "--image=$Image" "--service-account=$OkrServiceAccount" `
        --labels=purpose=ap-roster-preview --command=node --args=dist/scripts/ap-roster.js --tasks=1 --max-retries=1 `
        "--set-env-vars=OKR_STORAGE=firestore,FIRESTORE_PROJECT_ID=$project,OKR_ROSTER_BUCKET=$Bucket,OKR_ROSTER_APPLY=false"
}

if ($Stage -eq 'Schedule') {
    if (Invoke-RosterGcloud scheduler jobs list "--location=$region" "--filter=name~'/jobs/$job$'" '--format=value(name)') {
        throw 'A scheduler job already exists. Review it without replacing it.'
    }
    $target = Invoke-RosterGcloud run jobs describe $job "--region=$region" --format=json | ConvertFrom-Json
    $container = $target.spec.template.spec.template.spec.containers[0]
    $apply = $container.env | Where-Object name -eq 'OKR_ROSTER_APPLY'
    if ($target.metadata.labels.purpose -ne 'ap-roster-preview' -or $apply.value -ne 'false') { throw 'Expected preview job.' }

    $trigger = 'okr-ap-roster-trigger'
    $invoker = "$trigger@$project.iam.gserviceaccount.com"
    if (!$ResumeId) {
        Invoke-RosterGcloud iam service-accounts create $trigger --display-name=OkrApRosterTrigger
    }
    $id = Invoke-RosterGcloud iam service-accounts describe $invoker '--format=value(uniqueId)'
    if (!$id -or ($ResumeId -and $ResumeId -ne $id)) { throw 'Invoker identity mismatch.' }
    Write-Host "Schedule retry only: -ResumeId '$id'"
    Invoke-RosterGcloud run jobs add-iam-policy-binding $job "--region=$region" "--member=serviceAccount:$invoker" --role=roles/run.invoker
    $uri = "https://run.googleapis.com/v2/projects/$project/locations/$region/jobs/$($job):run"
    Invoke-RosterGcloud scheduler jobs create http $job "--location=$region" '--schedule=30 5 * * *' --time-zone=Asia/Shanghai `
        "--uri=$uri" --http-method=POST "--oauth-service-account-email=$invoker"
}
