plugins {
    `kotlin-dsl`
}

gradlePlugin {
    plugins {
        create("pluginsForCoolKids") {
            id = "rust"
            implementationClass = "RustPlugin"
        }
    }
}

repositories {
    google()
    mavenCentral()
}

dependencies {
    compileOnly(gradleApi())
    implementation("com.android.tools.build:gradle:9.5.3")
    // AGP on the buildSrc classpath otherwise shadows the application Kotlin compiler.
    implementation("org.jetbrains.kotlin:kotlin-gradle-plugin:2.5.0")
}

